-- Backdated requests now say WHICH half of the day is missing:
--   'clock_in'  — the day has no attendance record at all; the Admin picks both times (as before) and a closed
--                 record is created. Every request made before this migration is of this kind.
--   'clock_out' — the Employee clocked in but never out; the Admin picks only the clock-out time and the open
--                 record of that day is closed.
-- emp-api refuses a request whose kind does not match what the day already has.

alter table public.attendance_correction_requests
  add column if not exists kind text not null default 'clock_in'
    check (kind in ('clock_in', 'clock_out'));

-- The approved-times rule used to demand both times; a clock-out approval has only the clock-out time.
do $$
declare
  existing text;
begin
  for existing in
    select conname from pg_constraint
    where conrelid = 'public.attendance_correction_requests'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%approved_clock_in_at%'
  loop
    execute format('alter table public.attendance_correction_requests drop constraint %I', existing);
  end loop;
end $$;

alter table public.attendance_correction_requests
  add constraint attendance_correction_requests_approved_times_check
  check (
    (status = 'approved' and kind = 'clock_in'
      and approved_clock_in_at is not null and approved_clock_out_at is not null and approved_clock_out_at > approved_clock_in_at)
    or (status = 'approved' and kind = 'clock_out'
      and approved_clock_in_at is null and approved_clock_out_at is not null)
    or (status <> 'approved' and approved_clock_in_at is null and approved_clock_out_at is null)
  );

-- Same signature as before. For a 'clock_out' request p_clock_in_at is ignored (pass null) and the request's
-- Worksite is where the clock-out is recorded. Extra exceptions (matched in lib/attendance-corrections.ts):
--   'no open attendance to close' / 'clock-out must be after the existing clock-in'
create or replace function public.decide_attendance_correction(
  p_request_id uuid,
  p_decision text,
  p_decided_by uuid,
  p_note text,
  p_clock_in_at timestamptz,
  p_clock_out_at timestamptz
)
returns public.attendance_correction_requests
language plpgsql
set search_path = public
as $$
declare
  request_row public.attendance_correction_requests%rowtype;
  site_row public.worksites%rowtype;
  open_record public.attendance_records%rowtype;
  new_record_id uuid;
  result_row public.attendance_correction_requests%rowtype;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'decision must be approved or rejected';
  end if;

  select * into request_row from public.attendance_correction_requests where id = p_request_id for update;
  if not found then raise exception 'correction request not found'; end if;
  if request_row.status <> 'pending' then raise exception 'correction request is not pending'; end if;

  if p_decision = 'approved' and request_row.kind = 'clock_in' then
    if p_clock_in_at is null or p_clock_out_at is null then
      raise exception 'clock-out must be after clock-in';
    end if;
    if (p_clock_in_at at time zone 'Asia/Bangkok')::date <> request_row.work_date then
      raise exception 'clock-in must be on the requested date';
    end if;
    if p_clock_out_at <= p_clock_in_at then raise exception 'clock-out must be after clock-in'; end if;
    if p_clock_out_at - p_clock_in_at > interval '24 hours' then raise exception 'shift too long'; end if;
    if p_clock_in_at > now() or p_clock_out_at > now() then raise exception 'times must not be in the future'; end if;
    if exists (
      select 1 from public.attendance_records r
      where r.person_id = request_row.person_id
        and tstzrange(r.clock_in_at, coalesce(r.clock_out_at, 'infinity'::timestamptz)) && tstzrange(p_clock_in_at, p_clock_out_at)
    ) then
      raise exception 'overlaps existing attendance';
    end if;

    select * into site_row from public.worksites where id = request_row.worksite_id;

    insert into public.attendance_records (
      person_id, worksite_id, work_date,
      clock_in_at, clock_in_latitude, clock_in_longitude, clock_in_within_radius,
      clock_out_at, clock_out_latitude, clock_out_longitude, clock_out_within_radius,
      clock_in_photo_path, clock_out_worksite_id, correction_request_id
    ) values (
      request_row.person_id, request_row.worksite_id, request_row.work_date,
      p_clock_in_at, site_row.latitude, site_row.longitude, true,
      p_clock_out_at, site_row.latitude, site_row.longitude, true,
      request_row.photo_path, request_row.worksite_id, request_row.id
    ) returning id into new_record_id;
  elsif p_decision = 'approved' then
    -- clock_out: close the day's open record.
    if p_clock_out_at is null then raise exception 'clock-out must be after clock-in'; end if;
    select * into open_record from public.attendance_records r
    where r.person_id = request_row.person_id and r.work_date = request_row.work_date and r.clock_out_at is null
    order by r.clock_in_at desc limit 1
    for update;
    if not found then raise exception 'no open attendance to close'; end if;
    if p_clock_out_at <= open_record.clock_in_at then raise exception 'clock-out must be after the existing clock-in'; end if;
    if p_clock_out_at - open_record.clock_in_at > interval '24 hours' then raise exception 'shift too long'; end if;
    if p_clock_out_at > now() then raise exception 'times must not be in the future'; end if;

    select * into site_row from public.worksites where id = request_row.worksite_id;

    update public.attendance_records
    set clock_out_at = p_clock_out_at,
        clock_out_latitude = site_row.latitude,
        clock_out_longitude = site_row.longitude,
        clock_out_within_radius = true,
        clock_out_worksite_id = request_row.worksite_id,
        correction_request_id = coalesce(correction_request_id, request_row.id),
        updated_at = now()
    where id = open_record.id;
  end if;

  update public.attendance_correction_requests
  set status = p_decision, decision_note = p_note, decided_by = p_decided_by, decided_at = now(), updated_at = now(),
      approved_clock_in_at = case when p_decision = 'approved' and kind = 'clock_in' then p_clock_in_at end,
      approved_clock_out_at = case when p_decision = 'approved' then p_clock_out_at end
  where id = p_request_id
  returning * into result_row;

  return result_row;
end;
$$;

revoke all on function public.decide_attendance_correction(uuid, text, uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.decide_attendance_correction(uuid, text, uuid, text, timestamptz, timestamptz) to service_role;
