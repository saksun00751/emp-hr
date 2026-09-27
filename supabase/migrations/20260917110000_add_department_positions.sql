create table public.department_positions (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index department_positions_department_name_lower_key
  on public.department_positions (department_id, lower(name));
create index department_positions_department_id_idx
  on public.department_positions (department_id);

alter table public.employments
  add column position_id uuid references public.department_positions(id) on delete restrict;
create index employments_position_id_idx on public.employments(position_id);

-- Preserve existing free-text positions by turning each distinct title into
-- a position under its current department, then link the employment row.
insert into public.department_positions (department_id, name)
select distinct department_id, btrim(position)
from public.employments
where department_id is not null and btrim(position) <> ''
on conflict (department_id, lower(name)) do nothing;

update public.employments as employment
set position_id = position.id
from public.department_positions as position
where position.department_id = employment.department_id
  and lower(position.name) = lower(btrim(employment.position));

alter table public.department_positions enable row level security;

create policy department_positions_access
on public.department_positions for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = (select auth.uid())
    and resource = 'departments'
    and action = 'read'
    and granted
))
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = (select auth.uid())
    and resource = 'departments'
    and action in ('create', 'update')
    and granted
));

create policy department_positions_active_account_guard
on public.department_positions as restrictive
for all to authenticated
using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
