-- Repairs, third pass: a Repair Request is an expense approval request for a
-- repair (the employee asks the company to approve the cost), not a
-- repair-shop job. The workflow is pending -> approved | rejected (decided by
-- back office, like leave) or cancelled by the employee while pending. The
-- technician / expected date / progress tracking goes away and the cost
-- becomes the amount being requested.

alter table public.repair_requests drop constraint if exists repair_requests_status_check;

update public.repair_requests
set status = case status
  when 'reported' then 'pending'
  when 'accepted' then 'pending'
  when 'in_progress' then 'pending'
  when 'done' then 'approved'
  else status
end,
cost = coalesce(cost, 0);

alter table public.repair_requests
  add constraint repair_requests_status_check check (status in ('pending', 'approved', 'rejected', 'cancelled'));
alter table public.repair_requests alter column status set default 'pending';

alter table public.repair_requests alter column cost set not null;

alter table public.repair_requests
  drop column assigned_to,
  drop column expected_date,
  drop column resolution_note,
  drop column cancel_reason,
  drop column accepted_at,
  drop column started_at,
  drop column done_at,
  drop column updated_by;

alter table public.repair_requests
  add column decision_note text,
  add column decided_by uuid references public.profiles(id) on delete set null,
  add column decided_at timestamptz;
