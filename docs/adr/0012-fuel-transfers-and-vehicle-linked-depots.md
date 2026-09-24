# Fuel moves between depots through Fuel Transfers, and a depot can be a vehicle's cargo tank

> ADR-0013 supersedes the vehicle-link part of this decision (depot keepers replace it); Fuel Transfers themselves stand.

ADR-0010 ruled out transfers between depots: a depot's balance was opening + receipts − issues, and every litre left through an issue into a vehicle. That no longer fits. Some vehicles (fuel trucks) carry a tank whose fuel is later dispensed to other machines, and the driver refills that tank from a fixed depot. Recording this as an issue from the fixed depot would put the litres in the wrong place: they would appear consumed by the truck's engine while they are still stock.

## Decisions

- **A depot may be linked to one vehicle** (`fuel_depots.vehicle_id`, unique when set). That depot is the vehicle's **cargo tank**. The vehicle's own **engine tank** is not modelled as stock: fuelling the truck's engine stays an ordinary Fuel Issue (depot → vehicle). Only cargo-tank refills are Fuel Transfers. Keeping the two apart means an issue never means "into another depot" and a transfer never means "burned".
- **A Fuel Transfer** moves litres from one active depot to another active depot of the **same Fuel Type**, in one transaction that locks both depots in id order and rejects the result unless both end within `0 ≤ balance ≤ capacity`. It is final when recorded (no approval), editable and deletable by back-office staff only, audited like every other fuel record, and idempotent on a client request id for the Employee App.
- **The balance stays derived**: `opening + received − issued + transferred in − transferred out`. Nothing is cached. The depot's view, the range check, the ledger (each transfer appears in both depots, negative on the source and positive on the destination, each with its own running balance) and the monthly summary all use this formula.
- **Employee App**: the keeper, the employee holding the linked vehicle (Vehicle Assignment), moves fuel into that vehicle's depot from another depot of the same fuel type. The destination is derived from the token's person, never sent by the client. Transfers carry meter before/after at the source dispenser and 1 to 3 photos, like app-recorded issues.
- A vehicle that backs an active depot cannot be retired until it is unlinked; linking needs an active vehicle. Changing a depot's vehicle is allowed at any time because the balance belongs to the depot.

## Consequences

- A depot with transfers cannot be deleted and its Fuel Type stays locked, as for receipts and issues.
- ADR-0010's "no transfers" rule is superseded; the rest of ADR-0010 (derived balance, lock-then-check functions, audit trigger) is unchanged.
- Backdated transfers share ADR-0010's limitation: the range rule applies to the total, not chronologically.
- Reports that only counted receipts and issues must count transfers in and out, or a truck depot's closing balance will not reconcile.
