# Employees are assigned to a depot as keepers, replacing the depot's vehicle link

ADR-0012 let a depot back one vehicle (its cargo tank) and made the vehicle's assignee the only employee who could use the Employee App's depot menu. That tied access to a vehicle, allowed exactly one keeper per depot, and left receiving fuel from a supplier as a back-office-only job even though the person standing at the delivery is the depot's keeper.

## Decisions

- **Access follows employees, not vehicles.** An admin lists employees on the depot form (`fuel_depots.keeper_person_ids`, a `uuid[]` with a GIN index so the change is captured by the existing depot audit trigger and stays atomic with the depot save). Many keepers per depot, and one employee may keep several depots. `fuel_save_depot` validates every id (exists, not anonymized) and raises `FUEL_KEEPER_INVALID`. No foreign key: people are never hard-deleted.
- **The vehicle link is removed** (`fuel_depots.vehicle_id` and its unique index). Existing links were migrated: the linked vehicle's current assignee became a keeper.
- **A keeper may receive and transfer in, for the depots they keep.** They record a Fuel Receipt from a supplier (litres, price per litre, supplier, document number, 1 to 3 document photos, note) and move fuel into a kept depot from another active depot of the same fuel type. Receipts recorded in the app carry a price, unlike issues and transfers, which still show none. Not allowed: transfers out of a kept depot, editing or deleting, touching a depot they do not keep. Fuel issues stay open to every employee. Records are final when recorded; edit and delete stay back-office only and audited.
- **Receipts gain the same app fields as issues and transfers**: `recorded_via`, `created_by_person`, `client_request_id` (idempotent retry, with the unique-violation backstop) and up to two extra document paths beside the first. A back-office edit keeps those fields.
- The menu is shown only when at least one active depot lists the employee, decided by `GET /fuel/my-depots`.

## What ADR-0012 keeps and loses

- **Kept:** Fuel Transfers between same-type depots, the derived balance, range check under lock, ledger and monthly summary, meters and photos on app transfers, idempotency, and the engine tank versus cargo tank distinction (fuelling a truck's engine is still a Fuel Issue).
- **Lost:** the depot-to-vehicle link, "keeper = holder of the linked vehicle", the destination derived from the token's person (the destination now comes from the request body and must be a depot the caller keeps), and the rule that a vehicle backing an active depot cannot be retired (`prevent_vehicle_retire_with_assignment` is back to "unassign before retiring").

## Consequences

- Removing an employee from a depot's keepers, or an employee being anonymized or leaving, takes effect on the next request; their past records stay.
- Anonymizing a person leaves their id in `keeper_person_ids`; app access is already blocked by the token gate, and re-saving the keeper list from the back office then rejects the stale id.
- Receiving fuel from a phone puts prices in the Employee App's history for the person who recorded them.
