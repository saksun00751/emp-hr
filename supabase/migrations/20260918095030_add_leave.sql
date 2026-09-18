-- Leave (Employee App API + Admin approval, emp-app ticket 05): Admin-managed
-- Leave Types, Admin-set Leave Balances (no auto-accrual, per emp-app
-- grilling), Employee-submitted Leave Requests. Approving a request atomically
-- deducts its day count from the matching balance (see decide_leave_request
-- below) — rejecting an over-balance approval rather than letting the
-- balance go negative, since balances are otherwise entirely Admin-managed.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leave-attachments', 'leave-attachments', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave'));

alter table public.permission_preset_grants
  drop constraint if exists permission_preset_grants_resource_check;
alter table public.permission_preset_grants
  add constraint permission_preset_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave'));

create table public.leave_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index leave_types_name_lower_key on public.leave_types (lower(name));

create table public.leave_balances (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  remaining_days numeric not null default 0 check (remaining_days >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, leave_type_id)
);

-- 'cancelled' is a 4th status beyond the ticket's illustrative Pending/
-- Approved/Rejected list: a cancel-while-pending needs a status to move
-- to, distinct from a delete (kept for audit history, per every other
-- domain in this system never hard-deleting user-submitted records).
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  reason text not null check (btrim(reason) <> ''),
  attachment_path text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decision_note text,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index leave_requests_person_id_idx on public.leave_requests (person_id);
create index leave_requests_status_idx on public.leave_requests (status);

alter table public.leave_types enable row level security;
alter table public.leave_balances enable row level security;
alter table public.leave_requests enable row level security;

-- Admin/Owner access, same two-layer pattern as worksites: requirePermission
-- in lib/leave.ts as the first gate, this RLS as the second, on the
-- 'leave' permission-matrix resource. Employees never read/write these
-- tables through RLS at all — the Employee App API always uses the
-- service-role client (no auth.users row to satisfy `authenticated`, per
-- ADR-0004), same posture as lib/attendance.ts.
create policy leave_types_select on public.leave_types for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'read' and granted
));
create policy leave_types_insert on public.leave_types for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'create' and granted
));
create policy leave_types_update on public.leave_types for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
));

create policy leave_balances_select on public.leave_balances for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'read' and granted
));
create policy leave_balances_write on public.leave_balances for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
));

create policy leave_requests_select on public.leave_requests for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'read' and granted
));
create policy leave_requests_update on public.leave_requests for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
));

create policy leave_types_active_account_guard on public.leave_types as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy leave_balances_active_account_guard on public.leave_balances as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy leave_requests_active_account_guard on public.leave_requests as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());

-- Atomically approves or rejects a Pending Leave Request. On approval, locks
-- and re-checks the matching Leave Balance (which may have changed since
-- submission — another request could have been approved in between) and
-- deducts the requested day count; raises rather than letting the balance
-- go negative. On rejection, only the status/decision fields change.
create or replace function public.decide_leave_request(
  p_request_id uuid,
  p_decision text,
  p_decided_by uuid,
  p_note text
)
returns public.leave_requests
language plpgsql
set search_path = public
as $$
declare
  request_row public.leave_requests%rowtype;
  balance_row public.leave_balances%rowtype;
  requested_days numeric;
  result_row public.leave_requests%rowtype;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'decision must be approved or rejected';
  end if;

  select * into request_row from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'leave request not found'; end if;
  if request_row.status <> 'pending' then raise exception 'leave request is not pending'; end if;

  if p_decision = 'approved' then
    requested_days := (request_row.end_date - request_row.start_date) + 1;

    select * into balance_row
    from public.leave_balances
    where person_id = request_row.person_id and leave_type_id = request_row.leave_type_id
    for update;
    if not found or balance_row.remaining_days < requested_days then
      raise exception 'insufficient leave balance';
    end if;

    update public.leave_balances
    set remaining_days = remaining_days - requested_days, updated_at = now()
    where id = balance_row.id;
  end if;

  update public.leave_requests
  set status = p_decision, decision_note = p_note, decided_by = p_decided_by,
      decided_at = now(), updated_at = now()
  where id = p_request_id
  returning * into result_row;

  return result_row;
end;
$$;

-- Same lockdown as post_fueling and friends (20260917132951_fuel_module.sql):
-- Postgres grants EXECUTE to PUBLIC by default on function creation, which
-- would let any authenticated caller invoke this directly over RPC and
-- bypass lib/leave.ts's requireCan(supabase, "update") gate entirely.
revoke all on function public.decide_leave_request(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.decide_leave_request(uuid, text, uuid, text) to service_role;
