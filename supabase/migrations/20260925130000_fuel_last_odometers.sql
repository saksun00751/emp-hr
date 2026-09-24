-- Latest recorded odometer per vehicle in one query, for the Employee App's
-- vehicle picker (was one query per active vehicle).
create or replace function public.fuel_last_odometers()
returns table (vehicle_id uuid, odometer numeric, issued_at timestamptz)
language sql
stable
set search_path = public
as $$
  select distinct on (i.vehicle_id) i.vehicle_id, i.odometer, i.issued_at
  from fuel_issues i
  where i.odometer is not null
  order by i.vehicle_id, i.issued_at desc, i.created_at desc, i.id desc;
$$;

revoke all on function public.fuel_last_odometers() from public, anon, authenticated;
grant execute on function public.fuel_last_odometers() to service_role;

notify pgrst, 'reload schema';
