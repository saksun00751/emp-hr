-- Fix: employee codes collided once the sequence passed 999.
--
-- assign_employee_code() built the code as 'VSC-' || lpad(nextval(...)::text, 3, '0').
-- Postgres lpad() TRUNCATES a string longer than the target length, so sequence
-- 1000 produced 'VSC-100', 1234 produced 'VSC-123', and so on. Those collide with
-- the existing codes 100..999 (employments_employee_code_key), so creating the
-- 1000th employee failed, and on a database with gaps it could silently hand out a
-- wrong, ambiguous code.
--
-- The format is unchanged up to 999 (existing codes stay valid): VSC-001 .. VSC-999.
-- From 1000 the number simply keeps its full width: VSC-1000, VSC-12345.
create or replace function public.format_employee_code(p_seq bigint)
returns text
language sql
immutable
set search_path = public
as $$
  select 'VSC-' || case when p_seq < 1000 then lpad(p_seq::text, 3, '0') else p_seq::text end;
$$;

revoke all on function public.format_employee_code(bigint) from public, anon, authenticated;
grant execute on function public.format_employee_code(bigint) to service_role;

create or replace function public.assign_employee_code()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.employee_code is null or btrim(new.employee_code) = '' then
    new.employee_code := public.format_employee_code(nextval('public.employee_code_seq'));
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
