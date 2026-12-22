-- One optional photo per supply item. Private bucket; the app reads it through short-lived signed URLs
-- and writes it only from the server with the service-role client (same posture as repair-photos).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('supply-photos', 'supply-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.supply_items add column if not exists photo_path text;

-- Resetting "เบิกของ" in full deletes the catalog, so its photo files must be reported for removal too.
do $$
declare def text; patched text;
begin
  def := pg_get_functiondef('public.reset_data(text,boolean)'::regprocedure);
  patched := replace(def,
    $q$c := reset_supplies(c, p_target = 'supplies');$q$,
    $q$if p_target = 'supplies' then
        select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'supply-photos', 'path', photo_path) order by photo_path), '[]') into f
        from supply_items where photo_path is not null;
      end if;
      c := reset_supplies(c, p_target = 'supplies');$q$);
  if patched = def then raise exception 'reset_data photo patch did not apply'; end if;
  execute patched;
end $$;
