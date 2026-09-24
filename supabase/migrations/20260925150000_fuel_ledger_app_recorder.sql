-- The ledger's recorded_by column shows the employee (marked "แอป") for issues
-- the Employee App recorded, which have no back-office profile.
create or replace function public.fuel_ledger(
  p_depot_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_limit integer
)
returns table (
  kind text,
  id uuid,
  depot_id uuid,
  depot_name text,
  occurred_at timestamptz,
  delta_litres numeric,
  running_balance numeric,
  label text,
  has_file boolean,
  recorded_by text,
  file_count integer,
  meter_before numeric,
  meter_after numeric,
  recorded_via text
)
language sql
stable
set search_path = public
as $$
  with movements as (
    select 'receipt'::text as kind, r.id, r.depot_id, r.received_at as occurred_at, r.litres as delta,
           concat_ws(' · ', r.supplier_name, r.document_no) as label,
           (case when r.attachment_path is not null then 1 else 0 end)::integer as file_count,
           null::numeric as meter_before, null::numeric as meter_after, 'admin'::text as recorded_via,
           r.created_by, r.created_at
    from fuel_receipts r
    where p_depot_id is null or r.depot_id = p_depot_id
    union all
    select 'issue', i.id, i.depot_id, i.issued_at, -i.litres,
           concat_ws(' · ', v.license_plate, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')),
           ((case when i.photo_path is not null then 1 else 0 end)
             + (select count(*) from unnest(i.extra_photo_paths) x where x is not null))::integer,
           i.meter_before, i.meter_after, i.recorded_via,
           i.created_by, i.created_at
    from fuel_issues i
    join vehicles v on v.id = i.vehicle_id
    join people p on p.id = i.employee_id
    where p_depot_id is null or i.depot_id = p_depot_id
  ),
  running as (
    select m.*, d.name as depot_name,
           d.opening_balance_litres + sum(m.delta) over (
             partition by m.depot_id order by m.occurred_at, m.created_at, m.id
             rows between unbounded preceding and current row
           ) as running_balance
    from movements m
    join fuel_depots d on d.id = m.depot_id
  )
  select r.kind, r.id, r.depot_id, r.depot_name, r.occurred_at, r.delta, r.running_balance, r.label,
         r.file_count > 0, coalesce(pr.display_name, pr.username, nullif(btrim(concat_ws(' ', pp.first_name, pp.last_name)), '') || ' (แอป)'),
         r.file_count, r.meter_before, r.meter_after, r.recorded_via
  from running r
  left join profiles pr on pr.id = r.created_by
  left join people pp on pp.id = (select fi.created_by_person from fuel_issues fi where r.kind = 'issue' and fi.id = r.id)
  where r.occurred_at >= p_from and r.occurred_at < p_to
  order by r.occurred_at desc, r.created_at desc, r.id desc
  limit p_limit;
$$;

revoke all on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
