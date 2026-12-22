-- A shift belongs to one Bangkok day. A Clock In left open on an earlier day no longer blocks a new day:
-- it stays open until an Attendance Correction Request or an Admin closes it.
drop index public.attendance_records_one_open_per_person;
create unique index attendance_records_one_open_per_person_day
  on public.attendance_records (person_id, work_date)
  where clock_out_at is null;

-- decide_attendance_correction treated an open record as lasting forever, so one left-open day would block
-- approving any later missed day. An open record now only clashes with a range that contains its clock-in.
do $$
declare def text; patched text;
begin
  def := pg_get_functiondef('public.decide_attendance_correction(uuid,text,uuid,text,timestamptz,timestamptz)'::regprocedure);
  patched := replace(def,
    $q$tstzrange(r.clock_in_at, coalesce(r.clock_out_at, 'infinity'::timestamptz))$q$,
    $q$tstzrange(r.clock_in_at, coalesce(r.clock_out_at, r.clock_in_at), case when r.clock_out_at is null then '[]' else '[)' end)$q$);
  if patched = def then raise exception 'decide_attendance_correction patch did not apply'; end if;
  execute patched;
end $$;
