alter table public.company_settings
  add column site_title text not null default 'Emp-HR ระบบหลังบ้าน';

comment on column public.company_settings.company_name is
  'Website name shown in the application branding.';
comment on column public.company_settings.site_title is
  'Default browser-tab title and suffix for page titles.';
