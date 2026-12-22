-- Supply inventory (spec 2026-12-22-supply-inventory-design, ADR-0015).
-- Stock is an append-only movement ledger; every stock-touching write is a function that locks item rows.

create table public.supply_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index supply_categories_name_key on public.supply_categories (lower(btrim(name)));

create table public.supply_units (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index supply_units_name_key on public.supply_units (lower(btrim(name)));

create table public.supply_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 150),
  category_id uuid not null references public.supply_categories(id) on delete restrict,
  unit_id uuid not null references public.supply_units(id) on delete restrict,
  low_stock_threshold integer not null default 0 check (low_stock_threshold >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index supply_items_name_key on public.supply_items (lower(btrim(name)));
create index supply_items_category_idx on public.supply_items (category_id);
create index supply_items_unit_idx on public.supply_items (unit_id);

-- Existing request table: catalog requests use lines; legacy rows keep their free-text jsonb.
alter table public.supply_requests
  add column recorded_via text not null default 'app' check (recorded_via in ('app', 'admin'));
alter table public.supply_requests alter column items drop not null;
alter table public.supply_requests drop constraint supply_requests_items_check;
alter table public.supply_requests add constraint supply_requests_items_check
  check (items is null or (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 30));

create table public.supply_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.supply_requests(id) on delete cascade,
  item_id uuid not null references public.supply_items(id) on delete restrict,
  qty_requested integer not null check (qty_requested > 0),
  qty_approved integer check (qty_approved >= 0 and qty_approved <= qty_requested),
  unique (request_id, item_id)
);
create index supply_request_lines_item_idx on public.supply_request_lines (item_id);

create table public.supply_movements (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.supply_items(id) on delete restrict,
  kind text not null check (kind in ('receipt', 'issue', 'adjustment')),
  qty integer not null check (qty <> 0 and (kind <> 'receipt' or qty > 0) and (kind <> 'issue' or qty < 0)),
  request_id uuid references public.supply_requests(id) on delete set null,
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index supply_movements_item_idx on public.supply_movements (item_id, id desc);

alter table public.supply_categories enable row level security;
alter table public.supply_units enable row level security;
alter table public.supply_items enable row level security;
alter table public.supply_request_lines enable row level security;
alter table public.supply_movements enable row level security;
-- service_role is included: Supabase default privileges grant it everything, which would let the ledger be edited.
revoke all on public.supply_categories, public.supply_units, public.supply_items,
  public.supply_request_lines, public.supply_movements from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.supply_categories, public.supply_units, public.supply_items to service_role;
grant select, insert, update on public.supply_request_lines to service_role;
-- The ledger is insert-only: no update/delete is ever granted.
grant select, insert on public.supply_movements to service_role;
grant usage, select on sequence public.supply_movements_id_seq to service_role;

create view public.supply_item_stock as
select i.id as item_id, coalesce(sum(m.qty), 0)::integer as balance
from public.supply_items i
left join public.supply_movements m on m.item_id = i.id
group by i.id;
revoke all on public.supply_item_stock from public, anon, authenticated, service_role;
grant select on public.supply_item_stock to service_role;

-- ---------------------------------------------------------------------------
-- Functions (service_role only; the caller's profile id is passed as p_actor)
-- ---------------------------------------------------------------------------

create function public.supply_stock_of(p_item uuid) returns integer
language sql stable set search_path = public as $$
  select coalesce(sum(qty), 0)::integer from supply_movements where item_id = p_item
$$;

-- Validates a [{item_id, qty}] array and returns it ordered by item id (a stable lock order).
create function public.supply_prepare_lines(p_lines jsonb)
returns table (line_item uuid, line_qty integer)
language plpgsql set search_path = public as $$
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where jsonb_typeof(e) <> 'object' or e->>'item_id' is null or e->>'qty' is null) then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  begin
    perform (e->>'item_id')::uuid, (e->>'qty')::integer from jsonb_array_elements(p_lines) e;
  exception when others then
    raise exception using message = 'SUPPLY_INVALID';
  end;
  if exists (select 1 from jsonb_array_elements(p_lines) e where (e->>'qty')::integer <= 0) then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  if (select count(distinct e->>'item_id') from jsonb_array_elements(p_lines) e) <> jsonb_array_length(p_lines) then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) e
    left join supply_items i on i.id = (e->>'item_id')::uuid
    where i.id is null or not i.is_active
  ) then
    raise exception using message = 'SUPPLY_ITEM_UNAVAILABLE';
  end if;
  return query
    select (e->>'item_id')::uuid, (e->>'qty')::integer
    from jsonb_array_elements(p_lines) e order by 1;
end;
$$;

-- Employee App: submit a pending request. Idempotent on (person, client_request_id). Reserves nothing.
create function public.supply_submit_request(p_person uuid, p_lines jsonb, p_reason text, p_client_request_id uuid)
returns uuid
language plpgsql set search_path = public as $$
declare
  req_id uuid;
  l record;
  avail integer;
  iname text;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  if p_client_request_id is not null then
    select id into req_id from supply_requests where person_id = p_person and client_request_id = p_client_request_id;
    if found then return req_id; end if;
  end if;
  for l in select * from supply_prepare_lines(p_lines) loop
    avail := supply_stock_of(l.line_item);
    if l.line_qty > avail then
      select name into iname from supply_items where id = l.line_item;
      raise exception using message = 'SUPPLY_INSUFFICIENT',
        detail = json_build_object('item_name', iname, 'available', avail, 'requested', l.line_qty)::text;
    end if;
  end loop;
  begin
    insert into supply_requests (person_id, reason, client_request_id, recorded_via)
    values (p_person, btrim(p_reason), p_client_request_id, 'app') returning id into req_id;
  exception when unique_violation then
    select id into req_id from supply_requests where person_id = p_person and client_request_id = p_client_request_id;
    return req_id;
  end;
  insert into supply_request_lines (request_id, item_id, qty_requested)
  select req_id, line_item, line_qty from supply_prepare_lines(p_lines);
  return req_id;
end;
$$;

-- Approve (optionally with reduced quantities) or reject a pending request. Approval deducts stock atomically.
-- p_lines: null = approve everything as requested, else [{item_id, qty}] approved quantities (0..requested).
create function public.supply_decide_request(p_actor uuid, p_request uuid, p_decision text, p_lines jsonb, p_note text)
returns jsonb
language plpgsql set search_path = public as $$
declare
  req supply_requests%rowtype;
  l record;
  approved integer;
  avail integer;
  iname text;
  ids uuid[];
  any_approved boolean := false;
  legacy boolean;
  now_ts timestamptz := now();
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  select * into req from supply_requests where id = p_request for update;
  if not found then raise exception using message = 'SUPPLY_NOT_FOUND'; end if;
  if req.status <> 'pending' then raise exception using message = 'SUPPLY_NOT_PENDING'; end if;

  if p_decision = 'rejected' then
    if p_note is null or btrim(p_note) = '' then
      raise exception using message = 'SUPPLY_NOTE_REQUIRED';
    end if;
  else
    legacy := not exists (select 1 from supply_request_lines where request_id = p_request);
    if not legacy then
      if p_lines is not null then
        if jsonb_typeof(p_lines) <> 'array' or exists (
          select 1 from jsonb_array_elements(p_lines) e
          where jsonb_typeof(e) <> 'object' or e->>'qty' is null or not exists (
            select 1 from supply_request_lines r where r.request_id = p_request and r.item_id::text = e->>'item_id')
        ) then
          raise exception using message = 'SUPPLY_INVALID';
        end if;
      end if;
      select array_agg(item_id order by item_id) into ids from supply_request_lines where request_id = p_request;
      perform 1 from supply_items where id = any(ids) order by id for update;
      for l in select * from supply_request_lines where request_id = p_request order by item_id loop
        approved := l.qty_requested;
        if p_lines is not null then
          select (e->>'qty')::integer into approved from jsonb_array_elements(p_lines) e where e->>'item_id' = l.item_id::text;
          approved := coalesce(approved, l.qty_requested);
        end if;
        if approved < 0 or approved > l.qty_requested then
          raise exception using message = 'SUPPLY_INVALID';
        end if;
        if approved > 0 then
          avail := supply_stock_of(l.item_id);
          if approved > avail then
            select name into iname from supply_items where id = l.item_id;
            raise exception using message = 'SUPPLY_INSUFFICIENT',
              detail = json_build_object('item_name', iname, 'available', avail, 'requested', approved)::text;
          end if;
          insert into supply_movements (item_id, kind, qty, request_id, created_by)
          values (l.item_id, 'issue', -approved, p_request, p_actor);
          any_approved := true;
        end if;
        update supply_request_lines set qty_approved = approved where id = l.id;
      end loop;
      if not any_approved then raise exception using message = 'SUPPLY_INVALID'; end if;
    end if;
  end if;

  update supply_requests
  set status = p_decision, decision_note = nullif(btrim(coalesce(p_note, '')), ''),
      decided_by = p_actor, decided_at = now_ts, updated_at = now_ts
  where id = p_request;
  return jsonb_build_object('person_id', req.person_id, 'request_no', req.request_no);
end;
$$;

create function public.supply_cancel_request(p_person uuid, p_request uuid)
returns void
language plpgsql set search_path = public as $$
declare req supply_requests%rowtype;
begin
  select * into req from supply_requests where id = p_request and person_id = p_person for update;
  if not found then raise exception using message = 'SUPPLY_NOT_FOUND'; end if;
  if req.status <> 'pending' then raise exception using message = 'SUPPLY_NOT_PENDING'; end if;
  update supply_requests set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = p_request;
end;
$$;

-- Back office issues stock to an employee: an already-approved request, deducted at once.
create function public.supply_admin_issue(p_actor uuid, p_person uuid, p_lines jsonb, p_reason text)
returns uuid
language plpgsql set search_path = public as $$
declare
  req_id uuid;
  l record;
  avail integer;
  iname text;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using message = 'SUPPLY_INVALID';
  end if;
  if not exists (select 1 from people where id = p_person) then
    raise exception using message = 'SUPPLY_PERSON_NOT_FOUND';
  end if;
  perform 1 from supply_items where id in (select line_item from supply_prepare_lines(p_lines)) order by id for update;
  insert into supply_requests (person_id, reason, status, recorded_via, decided_by, decided_at)
  values (p_person, btrim(p_reason), 'approved', 'admin', p_actor, now()) returning id into req_id;
  -- The insert trigger queued a Telegram approval; this request needs none.
  delete from telegram_approval_outbox where request_kind = 'supply' and request_id = req_id;
  for l in select * from supply_prepare_lines(p_lines) loop
    avail := supply_stock_of(l.line_item);
    if l.line_qty > avail then
      select name into iname from supply_items where id = l.line_item;
      raise exception using message = 'SUPPLY_INSUFFICIENT',
        detail = json_build_object('item_name', iname, 'available', avail, 'requested', l.line_qty)::text;
    end if;
    insert into supply_request_lines (request_id, item_id, qty_requested, qty_approved)
    values (req_id, l.line_item, l.line_qty, l.line_qty);
    insert into supply_movements (item_id, kind, qty, request_id, created_by)
    values (l.line_item, 'issue', -l.line_qty, req_id, p_actor);
  end loop;
  return req_id;
end;
$$;

create function public.supply_receive(p_actor uuid, p_item uuid, p_qty integer, p_note text)
returns void
language plpgsql set search_path = public as $$
begin
  if p_qty is null or p_qty <= 0 then raise exception using message = 'SUPPLY_INVALID'; end if;
  perform 1 from supply_items where id = p_item for update;
  if not found then raise exception using message = 'SUPPLY_NOT_FOUND'; end if;
  insert into supply_movements (item_id, kind, qty, note, created_by)
  values (p_item, 'receipt', p_qty, nullif(btrim(coalesce(p_note, '')), ''), p_actor);
end;
$$;

create function public.supply_adjust(p_actor uuid, p_item uuid, p_delta integer, p_note text)
returns void
language plpgsql set search_path = public as $$
declare
  avail integer;
  iname text;
begin
  if p_delta is null or p_delta = 0 then raise exception using message = 'SUPPLY_INVALID'; end if;
  if p_note is null or btrim(p_note) = '' then raise exception using message = 'SUPPLY_NOTE_REQUIRED'; end if;
  select name into iname from supply_items where id = p_item for update;
  if not found then raise exception using message = 'SUPPLY_NOT_FOUND'; end if;
  avail := supply_stock_of(p_item);
  if avail + p_delta < 0 then
    raise exception using message = 'SUPPLY_INSUFFICIENT',
      detail = json_build_object('item_name', iname, 'available', avail, 'requested', -p_delta)::text;
  end if;
  insert into supply_movements (item_id, kind, qty, note, created_by)
  values (p_item, 'adjustment', p_delta, btrim(p_note), p_actor);
end;
$$;

-- Guard: a catalog request may only become approved through supply_decide_request, which writes the issue
-- movements first. This stops any other writer (e.g. an external Telegram approval bot doing a plain UPDATE)
-- from approving a request without deducting stock. Legacy (no lines), reject, cancel and admin-issue (INSERT) are unaffected.
create function public.supply_requests_guard_approval() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'pending' and new.status = 'approved'
     and exists (select 1 from supply_request_lines where request_id = new.id)
     and not exists (select 1 from supply_movements where request_id = new.id and kind = 'issue') then
    raise exception using message = 'SUPPLY_USE_DECIDE_FUNCTION';
  end if;
  return new;
end;
$$;
create trigger supply_requests_guard_approval before update of status on public.supply_requests
for each row execute function public.supply_requests_guard_approval();

-- Lock every supply_* function down to service_role.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'supply\_%' escape '\' and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Data Reset: the 'supplies' target clears everything; 'employees' clears the requests and the whole stock
-- ledger (like fuel records, so no balance is left that no longer matches history) but keeps the catalog
-- (items, categories, units), which has nothing to do with people.
-- ---------------------------------------------------------------------------
create function public.reset_supplies(p_counts jsonb, p_full boolean)
returns jsonb language plpgsql set search_path = public as $$
declare c jsonb := p_counts;
begin
  c := reset_delete(c, 'supply_movements');
  c := reset_delete(c, 'supply_request_lines');
  c := reset_delete(c, 'supply_requests');
  if p_full then
    c := reset_delete(c, 'supply_items');
    c := reset_delete(c, 'supply_units');
    c := reset_delete(c, 'supply_categories');
  end if;
  return c;
end $$;
revoke all on function public.reset_supplies(jsonb, boolean) from public, anon, authenticated, service_role;

do $$
declare def text; patched text;
begin
  def := pg_get_functiondef('public.reset_data(text,boolean)'::regprocedure);
  patched := replace(def, $q$c := reset_delete(c, 'supply_requests');$q$, $q$c := reset_supplies(c, p_target = 'supplies');$q$);
  if patched = def then raise exception 'reset_data patch did not apply'; end if;
  execute patched;
end $$;
