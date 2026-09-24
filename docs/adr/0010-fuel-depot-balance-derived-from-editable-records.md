# Fuel depot balance is derived from editable records, guarded by an audit log

The first fuel module (ADR-0006/0007/0008, removed 2026-09-24) used an immutable movement ledger with second-approver reversals, adjustments and corrections, a single company stock point plus tanker vehicles, and an External App API. It did not match how the business works: fuel is recorded by back-office staff, several depots exist, mistakes are fixed by editing, and nobody wanted approval queues.

We now store only the business records — Fuel Depots (with an opening balance), Fuel Receipts and Fuel Issues — and derive every balance as opening + Σ receipts − Σ issues. Records can be edited or deleted; each insert/update/delete is copied to `fuel_audit_log` by a trigger with the acting admin. Every write goes through a Postgres function that locks the affected depot rows (in id order) and rejects any result where a depot's balance would leave `0 ≤ balance ≤ capacity`, including edits that move a record between depots.

## Consequences

- There is no cached balance to drift; correctness depends only on the records and the lock-then-check functions.
- History is recoverable only through the audit log, not through the records themselves. Auditability is weaker than an immutable ledger — a deliberate trade for simplicity.
- Backdated records can make the *running* balance negative at some past moment even though the current balance is valid; the range rule applies to the total, not chronologically.
- Writes use the service-role client, so `auth.uid()` is null inside the functions; the actor is passed as `p_actor` and exposed to the audit trigger through the transaction-local setting `fuel.actor_id`.

ADR-0011 supersedes this ADR's assumption that Fuel Issues are recorded by back-office staff only: Employees now record them through the Employee App.

ADR-0012 supersedes this ADR's rule that there are no transfers between depots: fuel can now move between depots of the same fuel type, and the derived balance also counts transfers in and out.
