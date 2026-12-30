-- Lets emp-api edit a sent approval message once the request is decided outside Telegram.
alter table public.telegram_approval_outbox
  add column if not exists message_id bigint,
  add column if not exists closed_at timestamptz;
create index if not exists telegram_approval_outbox_open_idx
  on public.telegram_approval_outbox (id) where message_id is not null and closed_at is null;
