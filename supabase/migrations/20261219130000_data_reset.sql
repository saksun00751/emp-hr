-- Owner-only "reset data" (spec 2026-12-19-data-reset-design).
-- A future migration that adds a table, or grants to the default presets, must update reset_data().

create table public.data_reset_log (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  owner_username text not null,
  target text not null,
  counts jsonb not null,
  files jsonb not null default '[]',
  failed_files jsonb not null default '[]',
  created_at timestamptz not null default now()
);
alter table public.data_reset_log enable row level security;
create policy "data_reset_log_owner_select" on public.data_reset_log
  for select to authenticated using ((select public.is_owner()));
revoke all on public.data_reset_log from anon, authenticated;
grant select on public.data_reset_log to authenticated;
grant select, update on public.data_reset_log to service_role;

create function public.reset_delete(p_counts jsonb, p_table text, p_where text default 'true')
returns jsonb language plpgsql set search_path = public as $$
declare n bigint;
begin
  execute format('delete from public.%I where %s', p_table, p_where);
  get diagnostics n = row_count;
  return p_counts || jsonb_build_object(p_table, coalesce((p_counts->>p_table)::bigint, 0) + n);
end $$;
revoke all on function public.reset_delete(jsonb, text, text) from public, anon, authenticated, service_role;

create function public.reset_data(p_target text, p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  owner_name text;
  c jsonb := '{}';
  f jsonb := '[]';
  log_id bigint;
  r record;
  has_rows boolean;
  do_attendance boolean := p_target in ('attendance', 'worksites', 'employees');
  do_password boolean := p_target in ('password_resets', 'employees');
  do_leave boolean := p_target in ('leave', 'leave_setup', 'employees');
  do_payslips boolean := p_target in ('payslips', 'employees');
  do_fuel boolean := p_target in ('fuel_records', 'fuel_setup', 'employees', 'vehicles');
  do_repairs boolean := p_target in ('repairs', 'repair_types', 'employees');
  do_supplies boolean := p_target in ('supplies', 'employees');
  do_expenses boolean := p_target in ('expenses', 'expense_categories', 'employees');
begin
  select username into owner_name from profiles
  where id = auth.uid() and role = 'owner' and is_active and not must_change_password;
  if not found then raise exception 'RESET_NOT_OWNER'; end if;
  if p_target is null or p_target not in (
    'attendance', 'password_resets', 'leave', 'payslips', 'fuel_records', 'repairs', 'supplies', 'expenses',
    'employees', 'departments', 'worksites', 'vehicles', 'leave_setup', 'repair_types', 'expense_categories',
    'fuel_setup', 'admins', 'website'
  ) then raise exception 'RESET_UNKNOWN_TARGET'; end if;

  -- Everything below runs in a subtransaction; a dry run raises at the end to undo it.
  -- PL/pgSQL variables keep their values across that rollback.
  begin
    perform set_config('fuel.actor_id', auth.uid()::text, true);

    if do_fuel then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'fuel-attachments', 'path', p) order by p), '[]') into f
      from (
        select photo_path as p from fuel_issues union all select unnest(extra_photo_paths) from fuel_issues
        union all select photo_path from fuel_transfers union all select unnest(extra_photo_paths) from fuel_transfers
        union all select attachment_path from fuel_receipts union all select unnest(extra_attachment_paths) from fuel_receipts
      ) x where p is not null;
      c := reset_delete(c, 'fuel_issues');
      c := reset_delete(c, 'fuel_transfers');
      c := reset_delete(c, 'fuel_receipts');
    end if;

    if do_supplies then
      c := reset_delete(c, 'telegram_approval_audit', $q$request_kind = 'supply'$q$);
      c := reset_delete(c, 'supply_requests');
    end if;

    if do_expenses then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'expense-photos', 'path', p) order by p), '[]') into f
      from (select unnest(photo_paths) as p from expense_claims) x;
      c := reset_delete(c, 'telegram_approval_audit', $q$request_kind = 'expense'$q$);
      c := reset_delete(c, 'expense_claims');
    end if;

    if do_repairs or p_target = 'vehicles' then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'repair-photos', 'path', p) order by p), '[]') into f
      from (select unnest(photo_paths) as p from repair_requests where do_repairs or vehicle_id is not null) x;
      c := reset_delete(c, 'telegram_approval_audit', case when do_repairs then $q$request_kind = 'repair'$q$
        else $q$request_kind = 'repair' and request_id in (select id from public.repair_requests where vehicle_id is not null)$q$ end);
      c := reset_delete(c, 'repair_requests', case when do_repairs then 'true' else 'vehicle_id is not null' end);
    end if;

    if do_leave then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'leave-attachments', 'path', attachment_path) order by attachment_path), '[]') into f
      from leave_requests where attachment_path is not null;
      c := reset_delete(c, 'telegram_approval_audit', $q$request_kind = 'leave'$q$);
      c := reset_delete(c, 'leave_requests');
      c := reset_delete(c, 'leave_balances');
    end if;

    if do_attendance then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'attendance-photos', 'path', p) order by p), '[]') into f
      from (
        select clock_in_photo_path as p from attendance_records
        union select clock_out_photo_path from attendance_records
        union select photo_path from attendance_correction_requests
      ) x where p is not null;
      c := reset_delete(c, 'attendance_records');
      c := reset_delete(c, 'attendance_correction_requests');
    end if;

    if do_payslips then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'payslips', 'path', file_path) order by file_path), '[]') into f
      from payslips;
      c := reset_delete(c, 'payslips');
    end if;

    if do_password then c := reset_delete(c, 'password_reset_requests'); end if;

    if p_target = 'employees' then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'avatars', 'path', avatar_path) order by avatar_path), '[]') into f
      from people where avatar_path is not null;
      c := reset_delete(c, 'emergency_contacts');
      c := reset_delete(c, 'employee_app_sessions');
      c := reset_delete(c, 'line_links');
      c := reset_delete(c, 'line_login_codes');
      c := reset_delete(c, 'employments');
      update vehicles set assigned_employee_id = null where assigned_employee_id is not null;
      update fuel_depots set keeper_person_ids = '{}' where cardinality(keeper_person_ids) > 0;
      c := reset_delete(c, 'people');
    elsif p_target = 'departments' then
      update employments set department_id = null, position_id = null where department_id is not null or position_id is not null;
      c := reset_delete(c, 'department_positions');
      c := reset_delete(c, 'departments');
    elsif p_target = 'worksites' then
      c := reset_delete(c, 'worksites');
    elsif p_target = 'vehicles' then
      c := reset_delete(c, 'vehicles');
      c := reset_delete(c, 'vehicle_models');
      c := reset_delete(c, 'vehicle_brands');
      c := reset_delete(c, 'vehicle_types');
      insert into vehicle_types (name) values ('รถเก๋ง'), ('กระบะ'), ('ตู้'), ('มอเตอร์ไซค์');
    elsif p_target = 'leave_setup' then
      c := reset_delete(c, 'leave_type_tiers');
      c := reset_delete(c, 'leave_types');
      c := reset_delete(c, 'holidays');
    elsif p_target = 'repair_types' then
      c := reset_delete(c, 'repair_types');
      insert into repair_types (name, sort_order) values
        ('รถประจำตัว', 10), ('เครื่องจักร', 20), ('อุปกรณ์', 30), ('อื่นๆ', 40);
    elsif p_target = 'expense_categories' then
      c := reset_delete(c, 'expense_categories');
    elsif p_target = 'fuel_setup' then
      c := reset_delete(c, 'fuel_depots');
      c := reset_delete(c, 'fuel_types');
      insert into fuel_types (name) values ('ดีเซล');
    elsif p_target = 'admins' then
      c := reset_delete(c, 'telegram_approval_audit');
      c := reset_delete(c, 'telegram_approvers', $q$profile_id in (select id from public.profiles where role = 'admin')$q$);
      c := reset_delete(c, 'permission_grants');
      c := c || jsonb_build_object('profiles', (select count(*) from profiles where role = 'admin'));
      delete from auth.users where id in (select id from profiles where role = 'admin');
      c := reset_delete(c, 'permission_preset_grants');
      c := reset_delete(c, 'permission_presets');
      insert into permission_presets (id, name, description) values
        (1, 'บัญชี', 'ดูข้อมูลที่จำเป็นสำหรับงานบัญชีและเอกสารองค์กร'),
        (2, 'ผู้ดูแลระบบ', 'จัดการข้อมูลทุกโมดูลในระบบหลังบ้าน'),
        (3, 'พนักงานธุรการ', 'จัดการข้อมูลพนักงานและงานสนับสนุนทั่วไป');
      insert into permission_preset_grants (preset_id, resource, action, granted)
      select 2, resource, action, true
      from unnest(array['employees', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records']) resource
      cross join unnest(array['create', 'read', 'update', 'delete']) action;
      insert into permission_preset_grants (preset_id, resource, action, granted) values
        (1, 'employees', 'read', true), (1, 'departments', 'read', true), (1, 'vehicles', 'read', true),
        (1, 'fuel_stock', 'read', true), (1, 'fuel_records', 'read', true),
        (3, 'employees', 'create', true), (3, 'employees', 'read', true), (3, 'employees', 'update', true),
        (3, 'departments', 'read', true), (3, 'vehicles', 'read', true), (3, 'vehicles', 'update', true),
        (3, 'fuel_records', 'read', true);
    elsif p_target = 'website' then
      select f || coalesce(jsonb_agg(jsonb_build_object('bucket', 'site-branding', 'path', name) order by name), '[]') into f
      from storage.objects where bucket_id = 'site-branding';
      c := reset_delete(c, 'content_blocks');
      c := reset_delete(c, 'pages');
      c := reset_delete(c, 'company_settings');
      insert into company_settings (id) values (1);
      insert into pages (slug, title, sort_order) values
        ('home', 'Home', 1), ('about-us', 'About Us', 2), ('contact', 'Contact', 3), ('careers', 'Careers', 4);
      insert into content_blocks (page_id, block_type, position, content)
      select p.id, 'text', 1, 'Welcome to ' || p.title || '. Edit this text from the admin panel.' from pages p;
    end if;

    -- Last: the statements above write fuel audit rows.
    if do_fuel then c := reset_delete(c, 'fuel_audit_log'); end if;

    if p_dry_run is not false then raise exception using errcode = 'DRYRN'; end if;

    -- Restart numbering only for tables that ended up empty.
    for r in select * from (values
      ('people', 'employee_code_seq'),
      ('attendance_correction_requests', 'attendance_correction_requests_request_no_seq'),
      ('repair_requests', 'repair_requests_request_no_seq'),
      ('expense_claims', 'expense_claims_claim_no_seq'),
      ('supply_requests', 'supply_requests_request_no_seq'),
      ('password_reset_requests', 'password_reset_requests_request_no_seq')
    ) v(tbl, seq) where c ? v.tbl loop
      execute format('select exists (select 1 from public.%I)', r.tbl) into has_rows;
      if not has_rows then execute format('alter sequence public.%I restart with 1', r.seq); end if;
    end loop;
    if p_target = 'admins' then alter sequence public.permission_presets_id_seq restart with 4; end if;

    insert into data_reset_log (owner_id, owner_username, target, counts, files)
    values (auth.uid(), owner_name, p_target, c, f) returning id into log_id;
  exception when sqlstate 'DRYRN' then null;
  end;

  return jsonb_build_object('counts', c, 'files', f, 'log_id', log_id);
end $$;

revoke all on function public.reset_data(text, boolean) from public, anon, service_role;
grant execute on function public.reset_data(text, boolean) to authenticated;
