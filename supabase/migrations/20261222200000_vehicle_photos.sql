-- One optional photo per vehicle. Private bucket; the app reads it through short-lived signed URLs
-- and writes it only from the server with the service-role client (same posture as supply-photos).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vehicle-photos', 'vehicle-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.vehicles add column if not exists photo_path text;

-- Resetting "รถบริษัท" deletes the vehicles, so their photo files must be reported for removal too.
do $$
declare def text; patched text;
begin
  def := pg_get_functiondef('public.reset_data(text,boolean)'::regprocedure);
  patched := replace(def,
    $q$c := reset_delete(c, 'vehicles');$q$,
    $q$select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'vehicle-photos', 'path', photo_path) order by photo_path), '[]') into f
      from vehicles where photo_path is not null;
      c := reset_delete(c, 'vehicles');$q$);
  if patched = def then raise exception 'reset_data vehicle photo patch did not apply'; end if;
  execute patched;
end $$;
