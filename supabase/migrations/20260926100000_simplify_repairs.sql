-- Repairs, second pass: the app form no longer asks for urgency or location,
-- records the date of the report, and picks the item from company vehicles or
-- a typed name instead of a per-type "requires vehicle" flag.

alter table public.repair_requests
  drop column urgency,
  drop column worksite_id,
  drop column latitude,
  drop column longitude;

alter table public.repair_requests
  add column repair_date date not null default ((now() at time zone 'Asia/Bangkok')::date);

alter table public.repair_types drop column requires_vehicle;
