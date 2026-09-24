# Employees record fuel issues through the Employee App

ADR-0010 assumed Fuel Issues are entered by back-office staff. In practice the Employee who fuels the vehicle is the one who reads the meters and can photograph them, so the Employee App now records Fuel Issues directly (`POST /api/employee-app/fuel/issues`, spec `docs/superpowers/specs/2026-09-24-fuel-employee-app-api-design.md`).

- An app-recorded Fuel Issue is final at once. There is no supervisor confirmation step; correcting or deleting it stays a back-office action, audited as before.
- The Employee may fuel any active company Vehicle (the assigned one is only the default) from any active Fuel Depot.
- The issue stores meter before/after (litres are computed server-side as the difference and enforced by a check constraint) and one to three evidence photos, uploaded first to a per-person folder of the private `fuel-attachments` bucket.
- `recorded_via`, `created_by_person` and the audit log's `changed_by_person` identify the Employee. The person id always comes from the Employee App access token, never from the request body.
- A client-generated `client_request_id` makes the create idempotent, so a retry after a dropped response cannot deduct fuel twice. `fuel_save_issue` checks it after taking the depot lock.
- Employee-facing rules (odometer greater than the vehicle's previous one, photo ownership and count) live in TypeScript, not in SQL, so the back office can still enter looser data.
- The Employee App API exposes no price, amount or cost.

## Consequences

- Stock is now drawn down by many people concurrently; the existing lock-then-check in `fuel_save_issue` is what prevents overdraw.
- Employees can see every active depot's balance and every vehicle's last odometer, but only their own issue history.
- The audit log has two actor columns: `changed_by` (admin profile) and `changed_by_person` (Employee App person); exactly one is set for a given change.
