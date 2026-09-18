-- Attendance (Employee App API, emp-app ticket 04): each Employee is pinned
-- to one Home Worksite for Clock In/Out geofencing. This supersedes the
-- earlier "a Worksite has no relationship to Employees" design note in
-- CONTEXT.md — see that file's Language section and the emp-app spec's
-- Home Worksite decision for why: with free pick-any-active-Worksite
-- check-in, the geofence check is meaningless (an Employee could always
-- "clock in" at whichever active Worksite they happen to be standing
-- near). Pinning to one Home Worksite is what makes the radius check mean
-- anything.

alter table public.employments
  add column if not exists home_worksite_id uuid references public.worksites(id) on delete set null;

create index if not exists employments_home_worksite_id_idx
  on public.employments (home_worksite_id);

-- One row per Clock In/Out pair. `work_date` is the Bangkok-local calendar
-- date of clock-in, used to answer "today's status" quickly; it does NOT by
-- itself prevent clocking in twice in one day — the partial unique index
-- below (at most one open record per Employee, regardless of date) is what
-- enforces the one-open-pair-at-a-time rule, and also correctly blocks a
-- second clock-in if an Employee forgot to clock out before midnight.
create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete restrict,
  worksite_id uuid not null references public.worksites(id) on delete restrict,
  work_date date not null,
  clock_in_at timestamptz not null,
  clock_in_latitude double precision not null check (clock_in_latitude between -90 and 90),
  clock_in_longitude double precision not null check (clock_in_longitude between -180 and 180),
  clock_in_within_radius boolean not null,
  clock_out_at timestamptz,
  clock_out_latitude double precision check (clock_out_latitude between -90 and 90),
  clock_out_longitude double precision check (clock_out_longitude between -180 and 180),
  clock_out_within_radius boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (clock_out_at is null and clock_out_latitude is null and clock_out_longitude is null and clock_out_within_radius is null)
    or
    (clock_out_at is not null and clock_out_latitude is not null and clock_out_longitude is not null and clock_out_within_radius is not null)
  )
);

create index attendance_records_person_id_idx on public.attendance_records (person_id);
create index attendance_records_work_date_idx on public.attendance_records (work_date);

-- At most one OPEN record per Employee at any time, across all dates.
create unique index attendance_records_one_open_per_person
  on public.attendance_records (person_id)
  where clock_out_at is null;

alter table public.attendance_records enable row level security;

-- No policies, deliberately, same posture as employee_app_sessions: only
-- the service-role client (lib/attendance.ts) reads/writes this table.
-- Owners/Admins viewing attendance data is out of this ticket's scope (no
-- admin UI for it yet); Employees have no `auth.users` identity to
-- evaluate an `authenticated`-role policy against in the first place
-- (ADR-0004).
