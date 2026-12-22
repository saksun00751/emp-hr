-- Supply menu redesign (spec 2026-12-22-supply-menu-redesign-design).

-- movement_count lets the UI offer "delete" only for items with no history.
-- CREATE OR REPLACE VIEW may append columns; existing grants are kept.
create or replace view public.supply_item_stock as
select i.id as item_id,
       coalesce(sum(m.qty), 0)::integer as balance,
       count(m.id)::integer as movement_count
from public.supply_items i
left join public.supply_movements m on m.item_id = i.id
group by i.id;

-- Creates an item, optionally creating its category/unit by name, and an opening receipt, atomically.
-- Exactly one of (id, name) must be given for the category and for the unit.
-- A new name matching an existing one case-insensitively reuses it; an inactive match is refused.
create function public.supply_create_item(
  p_actor uuid, p_name text,
  p_category_id uuid, p_category_name text,
  p_unit_id uuid, p_unit_name text,
  p_threshold integer, p_opening_qty integer
) returns uuid
language plpgsql set search_path = public as $$
declare
  rec record;
  cat_id uuid;
  unit_ref uuid;
  item_id uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 150
     or p_threshold is null or p_threshold < 0
     or p_opening_qty is null or p_opening_qty < 0
     or (p_category_id is not null)::int + (coalesce(btrim(p_category_name), '') <> '')::int <> 1
     or (p_unit_id is not null)::int + (coalesce(btrim(p_unit_name), '') <> '')::int <> 1 then
    raise exception using message = 'SUPPLY_INVALID';
  end if;

  if p_category_id is not null then
    select id, is_active into rec from supply_categories where id = p_category_id;
    if not found then raise exception using message = 'SUPPLY_NOT_FOUND'; end if;
  else
    select id, is_active into rec from supply_categories where lower(btrim(name)) = lower(btrim(p_category_name));
    if not found then
      insert into supply_categories (name) values (btrim(p_category_name)) returning id, is_active into rec;
    end if;
  end if;
  if not rec.is_active then raise exception using message = 'SUPPLY_LOOKUP_INACTIVE'; end if;
  cat_id := rec.id;

  if p_unit_id is not null then
    select id, is_active into rec from supply_units where id = p_unit_id;
    if not found then raise exception using message = 'SUPPLY_NOT_FOUND'; end if;
  else
    select id, is_active into rec from supply_units where lower(btrim(name)) = lower(btrim(p_unit_name));
    if not found then
      insert into supply_units (name) values (btrim(p_unit_name)) returning id, is_active into rec;
    end if;
  end if;
  if not rec.is_active then raise exception using message = 'SUPPLY_LOOKUP_INACTIVE'; end if;
  unit_ref := rec.id;

  begin
    insert into supply_items (name, category_id, unit_id, low_stock_threshold)
    values (btrim(p_name), cat_id, unit_ref, p_threshold) returning id into item_id;
  exception when unique_violation then
    -- Raising here aborts the whole function, so a just-created category/unit is rolled back too.
    raise exception using message = 'SUPPLY_DUPLICATE_ITEM';
  end;

  if p_opening_qty > 0 then
    insert into supply_movements (item_id, kind, qty, note, created_by)
    values (item_id, 'receipt', p_opening_qty, 'ยอดตั้งต้น', p_actor);
  end if;
  return item_id;
end;
$$;

revoke all on function public.supply_create_item(uuid, text, uuid, text, uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.supply_create_item(uuid, text, uuid, text, uuid, text, integer, integer)
  to service_role;
