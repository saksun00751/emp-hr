-- Employees choose the Worksite at Clock Out too (they may finish the day at a
-- different site than they started). `worksite_id` stays the Clock In site;
-- `clock_out_worksite_id` is the site chosen at Clock Out, geofenced the same
-- way. Nullable: open records, and records closed before this migration or by
-- an Admin correction, have none.
--
-- attendance_records now has two foreign keys to worksites, so every
-- PostgREST embed of `worksites` must name its constraint
-- (worksites!attendance_records_worksite_id_fkey / ..._clock_out_worksite_id_fkey).

alter table public.attendance_records
  add column if not exists clock_out_worksite_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'attendance_records_clock_out_worksite_id_fkey'
  ) then
    alter table public.attendance_records
      add constraint attendance_records_clock_out_worksite_id_fkey
      foreign key (clock_out_worksite_id) references public.worksites(id) on delete restrict;
  end if;
end $$;
