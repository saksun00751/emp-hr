-- One-time codes that let an Owner/Admin link their Telegram account to their back-office profile.
-- emp-api issues a code on /start and stores only its SHA-256; emp-hr consumes it after login.
create table if not exists public.telegram_link_codes (
  code_hash text primary key,
  telegram_user_id text not null unique check (telegram_user_id ~ '^[0-9]+$'),
  telegram_label text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.telegram_link_codes enable row level security;
revoke all on public.telegram_link_codes from public, anon, authenticated;
grant select, insert, update, delete on public.telegram_link_codes to service_role;
