-- Payslip bulk upload & LINE send: payslips may now be images as well as PDFs,
-- and each row records whether/when it was sent over LINE.

alter table public.payslips
  add column file_type text not null default 'pdf' check (file_type in ('pdf', 'image')),
  add column file_mime text,
  add column file_name text,
  add column sent_at timestamptz,
  add column send_error text;

update storage.buckets
set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
where id = 'payslips';
