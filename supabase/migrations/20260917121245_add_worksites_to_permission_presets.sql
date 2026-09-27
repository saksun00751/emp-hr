alter table public.permission_preset_grants
  drop constraint permission_preset_grants_resource_check,
  add constraint permission_preset_grants_resource_check
    check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites'));

insert into public.permission_preset_grants (preset_id, resource, action, granted)
select 2, 'worksites', action, true
from unnest(array['create', 'read', 'update', 'delete']) action;

notify pgrst, 'reload schema';
