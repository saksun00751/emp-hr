-- Company holidays, half-day leave, and the day count stored on each Leave Request.
-- Additive only: code from before this migration keeps working.

create table public.holidays (
  date date primary key,
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);
alter table public.holidays enable row level security;

create policy holidays_select on public.holidays for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'read' and granted
));
create policy holidays_write on public.holidays for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'leave' and action = 'update' and granted
));
create policy holidays_active_account_guard on public.holidays as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());

alter table public.leave_requests
  add column day_part text not null default 'full' check (day_part in ('full', 'am', 'pm')),
  add column days numeric check (days > 0),
  add constraint leave_requests_half_day_single_date check (day_part = 'full' or start_date = end_date);

-- Decided requests keep the calendar count that was actually deducted.
update public.leave_requests set days = end_date - start_date + 1 where status <> 'pending';
-- Pending ones follow the new rule (Sundays off); a range of only Sundays stays null.
update public.leave_requests r set days = nullif((
  select count(*) from generate_series(r.start_date, r.end_date, interval '1 day') as d
  where extract(dow from d) <> 0
), 0) where r.status = 'pending';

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
    requested_days := coalesce(request_row.days, (request_row.end_date - request_row.start_date) + 1);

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
