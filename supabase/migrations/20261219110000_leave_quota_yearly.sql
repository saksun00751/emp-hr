-- Yearly leave quota: service-year tiers, carry-over, HR adjustment.

alter table public.leave_types
  add column carry_over_max_days numeric not null default 0 check (carry_over_max_days >= 0);

create table public.leave_type_tiers (
  leave_type_id uuid not null references public.leave_types(id) on delete cascade,
  min_years integer not null check (min_years >= 0),
  days numeric not null check (days >= 0 and days <= 366),
  primary key (leave_type_id, min_years)
);
alter table public.leave_type_tiers enable row level security;

create policy leave_type_tiers_select on public.leave_type_tiers for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'read' and granted
));
create policy leave_type_tiers_write on public.leave_type_tiers for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
));
create policy leave_type_tiers_active_account_guard on public.leave_type_tiers as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());

alter table public.leave_balances
  add column year integer not null default 2026,
  add column entitled_days numeric not null default 0 check (entitled_days >= 0),
  add column carried_days numeric not null default 0 check (carried_days >= 0),
  add column adjusted_days numeric not null default 0,
  add column used_days numeric not null default 0 check (used_days >= 0),
  add column adjustment_note text,
  add column is_manual boolean not null default false;

-- Existing balances become manual 2026 rows.
update public.leave_balances set adjusted_days = remaining_days, is_manual = true;

alter table public.leave_balances alter column year drop default;
alter table public.leave_balances drop column remaining_days;
alter table public.leave_balances add column remaining_days numeric
  generated always as (greatest(0, entitled_days + carried_days + adjusted_days - used_days)) stored;

alter table public.leave_balances drop constraint leave_balances_person_id_leave_type_id_key;
alter table public.leave_balances
  add constraint leave_balances_person_type_year_key unique (person_id, leave_type_id, year);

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
    where person_id = request_row.person_id
      and leave_type_id = request_row.leave_type_id
      and year = extract(year from request_row.start_date)::integer
    for update;
    if not found or balance_row.remaining_days < requested_days then
      raise exception 'insufficient leave balance';
    end if;

    update public.leave_balances
    set used_days = used_days + requested_days, updated_at = now()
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
