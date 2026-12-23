-- Formal Thai wording for the fallback Telegram notice (used when no detailed text reached the queue).
-- E'' so that \n is a real line break.
create or replace function public.enqueue_telegram_approval() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.telegram_approval_outbox (request_kind, request_id, message_text)
  values (TG_ARGV[0], new.id, format(E'มีคำขอ%s ใหม่รอการพิจารณา\nรหัสอ้างอิง: %s',
    case TG_ARGV[0] when 'leave' then 'การลา' when 'expense' then 'เบิกค่าใช้จ่าย'
      when 'repair' then 'แจ้งซ่อม' when 'supply' then 'เบิกวัสดุอุปกรณ์' else TG_ARGV[0] end,
    new.id)) on conflict do nothing;
  return new;
end;
$$;
