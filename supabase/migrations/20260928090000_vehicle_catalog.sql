-- Vehicle catalogs (types / brands / models) managed by admins. `vehicles`
-- references them by id. The legacy text columns `brand` and `model` stay
-- (many readers use them for labels) and are kept in sync by triggers, so
-- renaming a catalog entry updates every vehicle's label. `vehicle_type`
-- (the old 4-value enum) becomes a nullable legacy column that is no longer
-- written by the app; `type_id` replaces it.

create table public.vehicle_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vehicle_types_name_key on public.vehicle_types (lower(btrim(name)));

create table public.vehicle_brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vehicle_brands_name_key on public.vehicle_brands (lower(btrim(name)));

create table public.vehicle_models (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.vehicle_brands(id) on delete restrict,
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vehicle_models_brand_id_id_key unique (brand_id, id)
);
create unique index vehicle_models_brand_name_key on public.vehicle_models (brand_id, lower(btrim(name)));

alter table public.vehicles
  add column type_id uuid references public.vehicle_types(id) on delete restrict,
  add column brand_id uuid references public.vehicle_brands(id) on delete restrict,
  add column model_id uuid;

alter table public.vehicles alter column vehicle_type drop not null;
alter table public.vehicles drop constraint if exists vehicles_vehicle_type_check;

-- Backfill from the data already in `vehicles`.
insert into public.vehicle_types (name) values ('รถเก๋ง'), ('กระบะ'), ('ตู้'), ('มอเตอร์ไซค์');

insert into public.vehicle_brands (name)
select distinct on (lower(btrim(brand))) btrim(brand)
from public.vehicles
order by lower(btrim(brand)), created_at;

insert into public.vehicle_models (brand_id, name)
select distinct on (b.id, lower(btrim(v.model))) b.id, btrim(v.model)
from public.vehicles v
join public.vehicle_brands b on lower(btrim(b.name)) = lower(btrim(v.brand))
order by b.id, lower(btrim(v.model)), v.created_at;

update public.vehicles v
set type_id = t.id
from public.vehicle_types t
where t.name = case v.vehicle_type
  when 'sedan' then 'รถเก๋ง'
  when 'pickup' then 'กระบะ'
  when 'van' then 'ตู้'
  when 'motorcycle' then 'มอเตอร์ไซค์'
end;

update public.vehicles v
set brand_id = b.id
from public.vehicle_brands b
where lower(btrim(b.name)) = lower(btrim(v.brand));

update public.vehicles v
set model_id = m.id
from public.vehicle_models m
where m.brand_id = v.brand_id and lower(btrim(m.name)) = lower(btrim(v.model));

-- A vehicle's model must belong to its brand (MATCH SIMPLE: skipped while model_id is null).
alter table public.vehicles
  add constraint vehicles_brand_model_fk
  foreign key (brand_id, model_id) references public.vehicle_models (brand_id, id);

alter table public.vehicles add constraint vehicles_model_requires_brand check (model_id is null or brand_id is not null);

create index vehicles_type_id_idx on public.vehicles (type_id);
create index vehicles_brand_id_idx on public.vehicles (brand_id);
create index vehicles_model_id_idx on public.vehicles (model_id);

-- Keep the legacy text columns in sync with the catalogs.
create or replace function public.sync_vehicle_names()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.brand_id is not null then
    select name into new.brand from public.vehicle_brands where id = new.brand_id;
  end if;
  if new.model_id is not null then
    select name into new.model from public.vehicle_models where id = new.model_id;
  end if;
  return new;
end;
$$;

create trigger vehicles_sync_names
before insert or update of brand_id, model_id on public.vehicles
for each row execute function public.sync_vehicle_names();

create or replace function public.propagate_brand_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.vehicles set brand = new.name, updated_at = now() where brand_id = new.id;
  end if;
  return new;
end;
$$;

create trigger vehicle_brands_propagate_name
after update of name on public.vehicle_brands
for each row execute function public.propagate_brand_name();

create or replace function public.propagate_model_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.vehicles set model = new.name, updated_at = now() where model_id = new.id;
  end if;
  return new;
end;
$$;

create trigger vehicle_models_propagate_name
after update of name on public.vehicle_models
for each row execute function public.propagate_model_name();

-- RLS: same `vehicles` permission resource as the vehicles table. No delete
-- policy: catalog entries are deactivated, never deleted.
do $$
declare t text;
begin
  foreach t in array array['vehicle_types', 'vehicle_brands', 'vehicle_models'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      $p$create policy %I on public.%I for select to authenticated using (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'read' and granted))$p$,
      t || '_select', t);
    execute format(
      $p$create policy %I on public.%I for insert to authenticated with check (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'create' and granted))$p$,
      t || '_insert', t);
    execute format(
      $p$create policy %I on public.%I for update to authenticated using (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'update' and granted))
        with check (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'update' and granted))$p$,
      t || '_update', t);
    execute format(
      $p$create policy %I on public.%I as restrictive for all to authenticated
        using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready())$p$,
      t || '_active_account_guard', t);
  end loop;
end;
$$;

-- One-off: normalise legacy text to the catalog names (triggers did not exist during the backfill).
update public.vehicles v set brand = b.name from public.vehicle_brands b where v.brand_id = b.id and v.brand is distinct from b.name;
update public.vehicles v set model = m.name from public.vehicle_models m where v.model_id = m.id and v.model is distinct from m.name;

notify pgrst, 'reload schema';
