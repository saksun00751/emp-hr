-- Attendance photos: the Employee App takes a face photo at Clock In/Out,
-- uploads it first (POST /api/employee-app/attendance/photos), then sends the
-- returned storage path with the clock-in/clock-out request.
--
-- Same storage posture as avatars and leave attachments: a private bucket,
-- referenced from the row by object path (never a public URL — these are
-- face photos tied to a GPS position). Readers get short-lived signed URLs.
--
-- Nullable: records created before this migration (and clients that don't
-- send a photo yet) have none.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attendance-photos', 'attendance-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

alter table public.attendance_records
  add column if not exists clock_in_photo_path text,
  add column if not exists clock_out_photo_path text;
