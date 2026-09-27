alter table public.company_settings
  add column theme_preset text not null default 'violet'
  check (theme_preset in ('ocean', 'violet', 'emerald', 'sunset', 'rose'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'site-branding',
  'site-branding',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

comment on column public.company_settings.theme_preset is
  'Site-wide color preset applied to the shared design tokens.';
