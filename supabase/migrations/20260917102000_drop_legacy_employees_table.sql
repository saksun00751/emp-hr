-- `public.people` (+ `employments`) fully supersedes the original shallow
-- `public.employees` table (name/position/email/phone/start_date only) now
-- that the app captures full HR employee records via the new tables and
-- `profiles.employee_id` has been repointed at `people(id)` (migration
-- 20260917101000). `employees` has zero rows in every environment this
-- has run in -- this is a straight schema retirement, not a migration of
-- rows, but it is destructive (drops a table) so it is kept as its own
-- migration to review/apply separately from the additive changes above it.
drop table if exists public.employees;
