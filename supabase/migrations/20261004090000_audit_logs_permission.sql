-- Visibility permission for the admin "Log" menu (fuel audit history). Rows stay filtered by the fuel grants.
alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave', 'repairs', 'expenses', 'supplies', 'attendance_corrections', 'audit_logs'));

alter table public.permission_preset_grants
  drop constraint if exists permission_preset_grants_resource_check;
alter table public.permission_preset_grants
  add constraint permission_preset_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave', 'repairs', 'expenses', 'supplies', 'attendance_corrections', 'audit_logs'));
