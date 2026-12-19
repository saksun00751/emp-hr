-- Owner/Admin contact details are a phone number instead of an email.
-- `contact_email` is intentionally left in place so existing data is kept.
alter table public.profiles
  add column contact_phone text
  constraint profiles_contact_phone_format check (contact_phone ~ '^0[0-9]{9}$');
