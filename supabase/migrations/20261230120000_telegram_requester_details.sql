-- Name the requester (name, department, position) in the notice for requests created outside emp-api.
-- Runs inside the request insert, so a missing value only drops its line (concat_ws skips NULLs).
create or replace function public.enqueue_telegram_approval() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_department text;
  v_position text;
begin
  select nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), nullif(btrim(d.name), ''), nullif(btrim(e.position), '')
    into v_name, v_department, v_position
    from public.people p
    left join public.employments e on e.person_id = p.id
    left join public.departments d on d.id = e.department_id
    where p.id = new.person_id
    order by e.start_date desc nulls last
    limit 1;

  insert into public.telegram_approval_outbox (request_kind, request_id, message_text)
  values (TG_ARGV[0], new.id, concat_ws(E'\n',
    format('มีคำขอ%s ใหม่รอการพิจารณา', case TG_ARGV[0] when 'leave' then 'การลา' when 'expense' then 'เบิกค่าใช้จ่าย'
      when 'repair' then 'แจ้งซ่อม' when 'supply' then 'เบิกวัสดุอุปกรณ์' else TG_ARGV[0] end),
    'ผู้ยื่นคำขอ: ' || v_name,
    'แผนก: ' || v_department,
    'ตำแหน่ง: ' || v_position,
    'รหัสอ้างอิง: ' || new.id)) on conflict do nothing;
  return new;
end;
$$;
