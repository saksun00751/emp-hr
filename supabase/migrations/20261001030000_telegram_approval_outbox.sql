-- Durable, transactionally-enqueued Telegram approval notifications.
-- The AFTER INSERT trigger runs in the same transaction as the request insert: either both rows commit or neither does.
create table if not exists public.telegram_approval_outbox (
  id bigint generated always as identity primary key,
  request_kind text not null check (request_kind in ('leave', 'expense', 'repair')),
  request_id uuid not null,
  message_text text,
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  dead_lettered_at timestamptz,
  alerted_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (request_kind, request_id)
);
create index if not exists telegram_approval_outbox_due_idx
  on public.telegram_approval_outbox (available_at, id) where sent_at is null and dead_lettered_at is null;
alter table public.telegram_approval_outbox enable row level security;
revoke all on public.telegram_approval_outbox from public, anon, authenticated;
grant select, insert, update, delete on public.telegram_approval_outbox to service_role;
grant usage, select on sequence public.telegram_approval_outbox_id_seq to service_role;

-- Live approver mapping. Environment mappings remain a bootstrap/fallback, while this table can be changed without restart.
create table if not exists public.telegram_approvers (
  telegram_user_id text primary key check (telegram_user_id ~ '^[0-9]+$'),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.telegram_approvers enable row level security;
revoke all on public.telegram_approvers from public, anon, authenticated;
grant select, insert, update, delete on public.telegram_approvers to service_role;

-- Security audit only: never stores bot tokens, webhook secrets, rejection text, or document URLs.
create table if not exists public.telegram_approval_audit (
  id bigint generated always as identity primary key,
  telegram_update_id bigint,
  telegram_user_id text,
  profile_id uuid references public.profiles(id) on delete set null,
  request_kind text check (request_kind in ('leave', 'expense', 'repair')),
  request_id uuid,
  action text not null check (action in ('approve', 'reject_prompt', 'reject', 'ignored')),
  outcome text not null check (outcome in ('success', 'denied', 'failed', 'ignored')),
  detail_code text,
  api_request_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists telegram_approval_audit_created_idx on public.telegram_approval_audit (created_at desc);
create index if not exists telegram_approval_audit_request_idx on public.telegram_approval_audit (request_kind, request_id);
alter table public.telegram_approval_audit enable row level security;
revoke all on public.telegram_approval_audit from public, anon, authenticated;
grant select, insert, delete on public.telegram_approval_audit to service_role;
grant usage, select on sequence public.telegram_approval_audit_id_seq to service_role;

create or replace function public.enqueue_telegram_approval() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.telegram_approval_outbox (request_kind, request_id, message_text)
  values (TG_ARGV[0], new.id, format('มีคำขอ %s ใหม่\nรหัส: %s', TG_ARGV[0], new.id)) on conflict do nothing;
  return new;
end;
$$;

create or replace function public.remove_telegram_approval() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.telegram_approval_outbox where request_kind = TG_ARGV[0] and request_id = old.id;
  return old;
end;
$$;

drop trigger if exists leave_request_telegram_enqueue on public.leave_requests;
create trigger leave_request_telegram_enqueue after insert on public.leave_requests
for each row execute function public.enqueue_telegram_approval('leave');
drop trigger if exists expense_claim_telegram_enqueue on public.expense_claims;
create trigger expense_claim_telegram_enqueue after insert on public.expense_claims
for each row execute function public.enqueue_telegram_approval('expense');
drop trigger if exists repair_request_telegram_enqueue on public.repair_requests;
create trigger repair_request_telegram_enqueue after insert on public.repair_requests
for each row execute function public.enqueue_telegram_approval('repair');

drop trigger if exists leave_request_telegram_cleanup on public.leave_requests;
create trigger leave_request_telegram_cleanup after delete on public.leave_requests
for each row execute function public.remove_telegram_approval('leave');
drop trigger if exists expense_claim_telegram_cleanup on public.expense_claims;
create trigger expense_claim_telegram_cleanup after delete on public.expense_claims
for each row execute function public.remove_telegram_approval('expense');
drop trigger if exists repair_request_telegram_cleanup on public.repair_requests;
create trigger repair_request_telegram_cleanup after delete on public.repair_requests
for each row execute function public.remove_telegram_approval('repair');
