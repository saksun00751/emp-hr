-- Real deletes, real defaults, all rolled back at the end.
begin;

-- ---------- fixtures ----------
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'reset-owner@test.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'reset-admin@test.invalid');
insert into profiles (id, username, role, display_name, must_change_password) values
  ('00000000-0000-4000-8000-000000000001', 'reset-sql-owner', 'owner', 'Owner', false),
  ('00000000-0000-4000-8000-000000000002', 'reset-sql-admin', 'admin', 'Admin', false);
insert into permission_grants (admin_id, resource, action) values ('00000000-0000-4000-8000-000000000002', 'employees', 'read');
insert into telegram_approvers (telegram_user_id, profile_id) values
  ('999000111', '00000000-0000-4000-8000-000000000002'),
  ('999000222', '00000000-0000-4000-8000-000000000001');

insert into departments (id, name) values ('00000000-0000-4000-8000-000000000010', 'reset-dept');
insert into department_positions (id, department_id, name) values ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000010', 'reset-pos');
insert into worksites (id, name, google_maps_url, latitude, longitude, radius_meters) values ('00000000-0000-4000-8000-000000000012', 'reset-site', 'https://example.test', 13.7, 100.5, 100);
insert into people (id, first_name, last_name, avatar_path) values ('00000000-0000-4000-8000-000000000020', 'Reset', 'Person', 'reset/avatar.jpg');
insert into employments (person_id, employee_code, position, start_date, department_id, position_id, home_worksite_id) values
  ('00000000-0000-4000-8000-000000000020', 'RESET-1', 'p', current_date, '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012');
insert into emergency_contacts (person_id, name, phone) values ('00000000-0000-4000-8000-000000000020', 'c', '0800000000');
insert into employee_app_sessions (person_id, refresh_token_hash, expires_at) values ('00000000-0000-4000-8000-000000000020', 'reset-hash', now() + interval '1 day');
insert into line_links (person_id, line_user_id) values ('00000000-0000-4000-8000-000000000020', 'reset-line');
insert into line_login_codes (person_id, code_hash, expires_at) values ('00000000-0000-4000-8000-000000000020', 'reset-code', now() + interval '1 day');

insert into vehicle_types (id, name) values ('00000000-0000-4000-8000-000000000030', 'reset-type');
insert into vehicle_brands (id, name) values ('00000000-0000-4000-8000-000000000031', 'reset-brand');
insert into vehicle_models (id, brand_id, name) values ('00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000031', 'reset-model');
insert into vehicles (id, brand, model, license_plate, assigned_employee_id) values ('00000000-0000-4000-8000-000000000033', 'reset-brand', 'reset-model', 'RESET-99', '00000000-0000-4000-8000-000000000020');

insert into attendance_correction_requests (person_id, worksite_id, work_date, photo_path, reason) values
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000012', current_date - 1, 'reset/corr.jpg', 'r');
insert into attendance_records (person_id, worksite_id, work_date, clock_in_at, clock_in_latitude, clock_in_longitude, clock_in_within_radius, clock_in_photo_path) values
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000012', current_date, now(), 13.7, 100.5, true, 'reset/in.jpg');
insert into password_reset_requests (person_id, phone) values ('00000000-0000-4000-8000-000000000020', '0800000000');
insert into payslips (person_id, pay_period, file_path, file_type) values ('00000000-0000-4000-8000-000000000020', '2001-01-01', 'reset/pay.pdf', 'pdf');

insert into leave_types (id, name) values ('00000000-0000-4000-8000-000000000040', 'reset-leave');
insert into leave_type_tiers (leave_type_id, min_years, days) values ('00000000-0000-4000-8000-000000000040', 0, 1);
insert into holidays (date, name) values ('2001-01-01', 'reset-holiday');
insert into leave_balances (person_id, leave_type_id, year) values ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000040', 2001);
insert into leave_requests (person_id, leave_type_id, start_date, end_date, days, reason, attachment_path) values
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000040', '2001-01-02', '2001-01-02', 1, 'r', 'reset/leave.pdf');

insert into fuel_types (id, name) values ('00000000-0000-4000-8000-000000000050', 'reset-fuel');
insert into fuel_depots (id, name, fuel_type_id, capacity_litres, keeper_person_ids) values
  ('00000000-0000-4000-8000-000000000051', 'reset-depot-a', '00000000-0000-4000-8000-000000000050', 1000, array['00000000-0000-4000-8000-000000000020']::uuid[]),
  ('00000000-0000-4000-8000-000000000052', 'reset-depot-b', '00000000-0000-4000-8000-000000000050', 1000, '{}');
insert into fuel_receipts (depot_id, received_at, litres, unit_price) values ('00000000-0000-4000-8000-000000000051', now(), 100, 30);
insert into fuel_issues (depot_id, vehicle_id, employee_id, issued_at, litres) values ('00000000-0000-4000-8000-000000000051', '00000000-0000-4000-8000-000000000033', '00000000-0000-4000-8000-000000000020', now(), 10);
insert into fuel_transfers (from_depot_id, to_depot_id, transferred_at, litres) values ('00000000-0000-4000-8000-000000000051', '00000000-0000-4000-8000-000000000052', now(), 5);

insert into repair_types (id, name) values ('00000000-0000-4000-8000-000000000060', 'reset-repair');
insert into repair_requests (person_id, repair_type_id, item_name, description, cost, vehicle_id, photo_paths) values
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000060', 'car', 'd', 1, '00000000-0000-4000-8000-000000000033', array['reset/repair-car.jpg']),
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000060', 'tool', 'd', 1, null, array['reset/repair-tool.jpg']);
insert into supply_requests (person_id, items, reason) values ('00000000-0000-4000-8000-000000000020', '[{"name":"x","qty":1}]', 'r');
insert into supply_categories (id, name) values ('00000000-0000-4000-8000-000000000080', 'reset-supply-cat');
insert into supply_units (id, name) values ('00000000-0000-4000-8000-000000000081', 'reset-supply-unit');
insert into supply_items (id, name, category_id, unit_id) values
  ('00000000-0000-4000-8000-000000000082', 'reset-supply-item', '00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000081');
insert into supply_movements (item_id, kind, qty) values ('00000000-0000-4000-8000-000000000082', 'receipt', 10);
with r as (
  insert into supply_requests (person_id, reason, status) values ('00000000-0000-4000-8000-000000000020', 'r2', 'approved') returning id
), l as (
  insert into supply_request_lines (request_id, item_id, qty_requested, qty_approved)
  select id, '00000000-0000-4000-8000-000000000082', 2, 2 from r returning request_id
)
insert into supply_movements (item_id, kind, qty, request_id)
select '00000000-0000-4000-8000-000000000082', 'issue', -2, request_id from l;
insert into expense_categories (id, name) values ('00000000-0000-4000-8000-000000000070', 'reset-cat');
insert into expense_claims (person_id, category_id, amount, description, photo_paths) values
  ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000070', 1, 'd', array['reset/exp.jpg']);

-- One Telegram audit row per request kind, plus one that belongs to the admin only.
insert into telegram_approval_audit (action, outcome, detail_code, request_kind, request_id) values
  ('approve', 'success', 'reset-leave', 'leave', (select id from leave_requests where attachment_path = 'reset/leave.pdf')),
  ('approve', 'success', 'reset-expense', 'expense', (select id from expense_claims where category_id = '00000000-0000-4000-8000-000000000070')),
  ('approve', 'success', 'reset-repair', 'repair', (select id from repair_requests where item_name = 'car' and repair_type_id = '00000000-0000-4000-8000-000000000060')),
  ('approve', 'success', 'reset-supply', 'supply', (select id from supply_requests where person_id = '00000000-0000-4000-8000-000000000020' and items is not null));
insert into telegram_approval_audit (action, outcome, detail_code, profile_id) values ('ignored', 'ignored', 'reset-admin', '00000000-0000-4000-8000-000000000002');

-- ---------- expectations ----------
create temp table groups(g text, tbl text);
insert into groups values
  ('attendance','attendance_records'), ('attendance','attendance_correction_requests'),
  ('leave','leave_requests'), ('leave','leave_balances'),
  ('fuel','fuel_issues'), ('fuel','fuel_transfers'), ('fuel','fuel_receipts'), ('fuel','fuel_audit_log'),
  ('repairs','repair_requests'), ('supplies','supply_requests'), ('supplies','supply_request_lines'), ('supplies','supply_movements'),
  ('supply_catalog','supply_items'), ('supply_catalog','supply_units'), ('supply_catalog','supply_categories'), ('expenses','expense_claims'),
  ('payslips','payslips'), ('password','password_reset_requests'),
  ('people','people'), ('people','employments'), ('people','emergency_contacts'), ('people','employee_app_sessions'),
  ('people','line_links'), ('people','line_login_codes'),
  ('departments','departments'), ('departments','department_positions'),
  ('worksites','worksites'),
  ('vehicles','vehicles'), ('vehicles','vehicle_models'), ('vehicles','vehicle_brands'), ('vehicles','vehicle_types'),
  ('leave_setup','leave_types'), ('leave_setup','leave_type_tiers'), ('leave_setup','holidays'),
  ('repair_types','repair_types'), ('expense_categories','expense_categories'),
  ('fuel_setup','fuel_depots'), ('fuel_setup','fuel_types'),
  ('admins','profiles'), ('admins','permission_grants'), ('admins','permission_presets'),
  ('admins','permission_preset_grants'), ('admins','telegram_approvers'),
  ('website','pages'), ('website','content_blocks'), ('website','company_settings');

create temp table targets(target text, gs text[]);
insert into targets values
  ('attendance', '{attendance}'), ('password_resets', '{password}'), ('leave', '{leave}'), ('payslips', '{payslips}'),
  ('fuel_records', '{fuel}'), ('repairs', '{repairs}'), ('supplies', '{supplies,supply_catalog}'), ('expenses', '{expenses}'),
  ('employees', '{people,attendance,password,leave,payslips,fuel,repairs,supplies,expenses}'),
  ('departments', '{departments}'), ('worksites', '{worksites,attendance}'), ('vehicles', '{vehicles,fuel}'),
  ('leave_setup', '{leave_setup,leave}'), ('repair_types', '{repair_types,repairs}'),
  ('expense_categories', '{expense_categories,expenses}'), ('fuel_setup', '{fuel_setup,fuel}'),
  ('admins', '{admins}'), ('website', '{website}');

create function pg_temp.n(tbl text) returns bigint language plpgsql as $$
declare c bigint; begin execute format('select count(*) from public.%I', tbl) into c; return c; end $$;

-- Rows left in a table that the target clears or restores.
create function pg_temp.expected(target text, tbl text) returns bigint language sql as $$
  select case
    when tbl = 'vehicle_types' then 4
    when tbl = 'repair_types' then 4
    when tbl = 'fuel_types' then 1
    when tbl = 'permission_presets' then 3
    when tbl = 'permission_preset_grants' then 40
    when tbl in ('pages', 'content_blocks') then 4
    when tbl = 'company_settings' then 1
    when tbl = 'telegram_approvers' then (select count(*) from public.telegram_approvers a join public.profiles p on p.id = a.profile_id where p.role = 'owner')
    when tbl = 'profiles' then (select count(*) from public.profiles where role = 'owner')
    when target = 'vehicles' and tbl = 'repair_requests' then (select count(*) from public.repair_requests where vehicle_id is null)
    else 0
  end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- ---------- every target: dry run changes nothing and predicts the real run ----------
create function pg_temp.check_target(p_target text) returns void language plpgsql as $$
declare
  r record; before jsonb := '{}'; dry jsonb; real_run jsonb; cleared text[];
  seq_before bigint;
begin
  select array_agg(g.tbl) into cleared from groups g join targets t on g.g = any(t.gs) where t.target = p_target;
  if p_target = 'vehicles' then cleared := cleared || '{repair_requests}'::text[]; end if;
  for r in select distinct tbl from groups loop before := before || jsonb_build_object(r.tbl, pg_temp.n(r.tbl)); end loop;
  select last_value into seq_before from public.employee_code_seq;

  dry := public.reset_data(p_target, true);
  for r in select distinct tbl from groups loop
    assert pg_temp.n(r.tbl) = (before->>r.tbl)::bigint, format('%s: dry run changed %s', p_target, r.tbl);
  end loop;
  assert (select last_value from public.employee_code_seq) = seq_before, p_target || ': dry run moved a sequence';

  real_run := public.reset_data(p_target, false);
  -- fuel_audit_log also receives rows during the run, so its count is not predictable from outside.
  assert (dry->'counts') - 'fuel_audit_log' = (real_run->'counts') - 'fuel_audit_log', p_target || ': preview differs from real run';
  assert dry->'files' = real_run->'files', p_target || ': preview files differ';

  for r in select distinct tbl from groups loop
    if r.tbl = any(cleared) then
      assert pg_temp.n(r.tbl) = pg_temp.expected(p_target, r.tbl),
        format('%s: %s has %s rows, expected %s', p_target, r.tbl, pg_temp.n(r.tbl), pg_temp.expected(p_target, r.tbl));
    elsif r.tbl <> 'fuel_audit_log' then
      assert pg_temp.n(r.tbl) = (before->>r.tbl)::bigint, format('%s: unrelated table %s changed', p_target, r.tbl);
    end if;
  end loop;
  assert exists (select 1 from public.data_reset_log where id = (real_run->>'log_id')::bigint and target = p_target), p_target || ': no log row';

  for r in select * from (values
    ('reset-leave', '{leave,leave_setup,employees,admins}'::text[]),
    ('reset-expense', '{expenses,expense_categories,employees,admins}'),
    ('reset-repair', '{repairs,repair_types,vehicles,employees,admins}'),
    ('reset-supply', '{supplies,employees,admins}'),
    ('reset-admin', '{admins}')
  ) v(code, removed_by) loop
    assert exists (select 1 from public.telegram_approval_audit where detail_code = r.code) <> (p_target = any(r.removed_by)),
      format('%s: telegram audit row %s handled wrongly', p_target, r.code);
  end loop;
end $$;

-- One savepoint per target, so each starts from the same fixtures.
savepoint s; select pg_temp.check_target('attendance'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('password_resets'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('leave'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('payslips'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('fuel_records'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('repairs'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('supplies'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('expenses'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('departments'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('worksites'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('leave_setup'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('repair_types'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('expense_categories'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('fuel_setup'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('admins'); rollback to savepoint s;
savepoint s; select pg_temp.check_target('website'); rollback to savepoint s;

savepoint s;
select pg_temp.check_target('vehicles');
do $$ begin assert exists (select 1 from public.repair_requests where item_name = 'tool'), 'vehicles: non-vehicle repair was deleted'; end $$;
rollback to savepoint s;

savepoint s;
do $$ declare r jsonb; begin
  r := public.reset_data('vehicles', true);
  assert r->'files' @> '[{"bucket":"repair-photos","path":"reset/repair-car.jpg"}]', 'vehicle repair photo not listed';
  assert not r->'files' @> '[{"bucket":"repair-photos","path":"reset/repair-tool.jpg"}]', 'other repair photo listed';
end $$;
select pg_temp.check_target('employees');
do $$ begin
  assert exists (select 1 from public.vehicles where license_plate = 'RESET-99' and assigned_employee_id is null), 'employees: vehicle lost';
  assert exists (select 1 from public.fuel_depots where name = 'reset-depot-a' and keeper_person_ids = '{}'), 'employees: keeper not removed';
  assert (select nextval('public.employee_code_seq')) = 1, 'employees: code did not restart';
end $$;
rollback to savepoint s;

-- ---------- a late failure undoes everything, sequences included ----------
savepoint s;
select nextval('public.employee_code_seq');
create function pg_temp.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
create trigger reset_boom before insert on public.data_reset_log for each row execute function pg_temp.boom();
do $$
declare seq_before bigint; people_before bigint;
begin
  select last_value into seq_before from public.employee_code_seq;
  select count(*) into people_before from public.people;
  begin
    perform public.reset_data('employees', false);
    assert false, 'expected boom';
  exception when others then assert sqlerrm = 'boom', sqlerrm;
  end;
  assert (select count(*) from public.people) = people_before, 'people not restored';
  assert (select last_value from public.employee_code_seq) = seq_before, 'sequence not restored';
end $$;
rollback to savepoint s;

-- ---------- a null dry_run is a dry run ----------
do $$
declare before_count bigint;
begin
  select count(*) into before_count from public.supply_requests;
  perform public.reset_data('supplies', null);
  assert (select count(*) from public.supply_requests) = before_count, 'null dry_run deleted rows';
end $$;

-- ---------- who may call ----------
do $$
declare sub text;
begin
  foreach sub in array array['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000ff'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', sub)::text, true);
    begin
      perform public.reset_data('supplies', true);
      assert false, 'non-owner was allowed';
    exception when others then assert sqlerrm = 'RESET_NOT_OWNER', sqlerrm;
    end;
  end loop;
  assert not has_function_privilege('anon', 'public.reset_data(text, boolean)', 'execute'), 'anon can execute';
  assert not has_function_privilege('authenticated', 'public.reset_delete(jsonb, text, text)', 'execute'), 'helper is exposed';
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);
  begin
    perform public.reset_data('nope', true);
    assert false, 'unknown target accepted';
  exception when others then assert sqlerrm = 'RESET_UNKNOWN_TARGET', sqlerrm;
  end;
end $$;

rollback;
