# Admin account management is Owner-exclusive, not a permission-matrix resource

Every other resource (Employees, Website Content, Company Settings) is CRUD-gated per Admin via the permission matrix that Owners configure. Admin account management (create/edit/delete Admins, grant their permissions) is deliberately excluded from that matrix and hard-coded as Owner-only. Making it a grantable resource would let an Owner delegate it to an Admin, who could then grant themselves (or another Admin) broader permissions than the Owner intended — a privilege-escalation path. We accepted less flexibility here in exchange for a permission system that can't be turned against itself.

## Consequences

There is no way, even for an Owner, to delegate Admin-management to another Admin. If that's ever needed, it requires deliberately reopening this decision, not just flipping a permission bit.
