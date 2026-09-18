-- Employee profile photo storage (Employee App API, emp-app ticket 07): a
-- private avatar bucket, referenced from `people` by path (never a public
-- URL — always resolved to a signed URL on read, same posture as
-- leave-attachments/payslips).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.people
  add column if not exists avatar_path text;
