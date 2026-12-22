-- Admins switch each holiday on or off. Only switched-on days cost no leave and show in the app.
-- Default true: days added by hand, and rows written by code older than this migration, stay holidays.
-- Imported days are written with false.

alter table public.holidays add column is_active boolean not null default true;
