-- Human-readable profile name, intentionally separate from `username`.
-- `username` remains the stable Auth Login identifier while this value can
-- contain Thai text, spaces, and punctuation for presentation throughout
-- the back office. Existing accounts keep a useful value after deployment.
alter table public.profiles
  add column display_name text;

update public.profiles
set display_name = username
where display_name is null;

alter table public.profiles
  alter column display_name set default 'ผู้ใช้งาน',
  alter column display_name set not null,
  add constraint profiles_display_name_length
    check (char_length(btrim(display_name)) between 1 and 100);

comment on column public.profiles.display_name is
  'Editable human-readable name for Owner/Admin UI; never used for authentication.';
