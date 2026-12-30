-- The admin panel shows pending-request badges and toasts as requests arrive. Realtime applies each table's select
-- policy, so an Admin is only told about requests they may already read.
do $$
declare
  request_table text;
begin
  foreach request_table in array array[
    'leave_requests', 'repair_requests', 'expense_claims', 'supply_requests',
    'attendance_correction_requests', 'password_reset_requests'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = request_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', request_table);
    end if;
  end loop;
end $$;
