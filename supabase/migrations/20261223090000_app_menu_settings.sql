-- Menus of the employee app that HR has switched off, company-wide. Empty = everything on.
-- Keys are defined in lib/app-menus.ts (and mirrored by emp-api and both apps).
alter table public.company_settings
  add column if not exists disabled_app_menus text[] not null default '{}';
