# PostgreSQL database design

**Status.** Phase 3 implements the private schema, lifecycle protections and database role foundation. Phase 6 adds the read-only public view with a temporary safeguard while Q2 remains open. See the [database setup](database-setup.md) for migration commands and role provisioning.

```mermaid
erDiagram
  DOCTOR ||--o| STAFF_ACCOUNT : "has doctor login"
  DOCTOR ||--o{ QUEUE_DAY : "receives registrations"
  QUEUE_DAY ||--o{ VISIT : "allocates numbers"
  VISIT ||--|| VISIT_DETAILS : "captures registration"
```

## Relations and integrity

All base tables belong to a private schema. IDs below are generated primary keys unless the table specifies a composite or shared key. Required fields are non-null. Use restrictive foreign keys to preserve referenced activity.

| Table | Columns and keys | Rules |
| --- | --- | --- |
| doctor | id, display_label, active, token_version | Require a nonblank public label. Existing doctors default to active and token version zero. Deactivation increments the version. |
| staff_account | id, unique login, password_hash, role, nullable unique doctor_id FK → doctor | Roles are FRONT_DESK, DOCTOR and ADMIN. Only a doctor account has a doctor_id. Store BCrypt hashes. |
| queue_day | doctor_id FK → doctor, clinic_date (date), last_number (integer) | Composite PK (doctor_id, clinic_date). Require a positive last_number. Create the row on first allocation. |
| visit | id, doctor_id, clinic_date, queue_number, state, registered_at, nullable called_at and done_at | Composite FK (doctor_id, clinic_date) → queue_day. Unique (doctor_id, clinic_date, queue_number). Positive queue_number. |
| visit_details | visit_id PK and FK → visit, patient_name, age, mobile | One registration snapshot per visit. Store mobile as text to preserve prefixes and leading zeroes. Require nonblank name and mobile and a nonnegative integer age. Do not infer patient identity from a phone number. |

Create visit and details together in the registration transaction. The shared key prevents multiple details rows per visit; the service ensures every successful registration has one. Separating the sensitive snapshot lets the view owner operate without reading patient fields. It also preserves age as registered without a speculative longitudinal patient registry.

**Lifecycle checks.** Store registration, call and completion times as UTC instants in PostgreSQL `timestamptz` columns. Convert to Asia/Kolkata for clinic-local display. WAITING requires absent called_at and done_at. CALLED requires called_at only. DONE requires both. Require registered_at ≤ called_at ≤ done_at whenever the corresponding values exist. The trigger requires visits to start in WAITING, permits only WAITING → CALLED → DONE and preserves registration fields and previously recorded event times. Conditional service updates will enforce the expected visit and owner. The partial unique index on `(doctor_id) WHERE state = 'CALLED'` enforces one active called visit per doctor across **all clinic dates**. This is an engineering constraint. The clinic still needs to decide how unfinished visits are handled at day end, including whether a distinct disposition is needed.

**Access indexes.** The unique queue key supports lookup by doctor and registration date. For Call Next, index (doctor_id, clinic_date, queue_number) for WAITING rows. For today's front-desk activity, index (clinic_date, registered_at, id) for deterministic ordering. Validate these choices using representative data and query plans.

## Allocation and transitions

1. At registration, capture one server instant, derive `clinic_date` using the centralized clinic timezone setting configured to `Asia/Kolkata`, and validate the selected doctor. Use that instant for `registered_at` and that date for allocation even if the transaction commits after local midnight. In one staff transaction, insert a queue_day with last_number = 1. On composite-key conflict increment the stored last_number and use RETURNING to obtain the assigned value. PostgreSQL serializes conflicting allocations on that key. Separate doctors and dates have independent counters. [PostgreSQL INSERT](https://www.postgresql.org/docs/current/sql-insert.html)
2. Insert the WAITING visit and private details in the same transaction. Return confirmation after commit. If the details insert fails, the counter and visit roll back together. A timeout after commit is ambiguous to the client. Avoid automatically replaying registration; uniqueness of numbers does not deduplicate patient submissions.
3. For Call Next and Done, acquire a `FOR NO KEY UPDATE` lock on the authenticated doctor's row first. Registration holds a shared doctor-row lock from eligibility validation through commit. Doctor actions and Admin status changes serialize against that shared lock. Re-read state in a separate statement under the lock at READ COMMITTED. For a call, require no current patient and select the lowest eligible waiting number within the active queue. For Done, require the expected visit ID, owner and CALLED state. Set the transition timestamp after acquiring the lock. Commit before returning. A second concurrent action sees the committed result and cannot silently complete a different patient.

Registration date stays attached to the original event. Today's registration report filters `clinic_date` using the current Asia/Kolkata business date. Derive dates from the centralized setting independently of the database session timezone. The temporary Phase 5 safeguard returns `409 QUEUE_POLICY_PENDING` on doctor queue reads and transitions when an earlier clinic date has any unfinished visit for the authenticated doctor. The queue read evaluates the safeguard and reads the current and waiting visits in a single SQL statement. Doctor transitions check the safeguard after locking the doctor row. The clinic still needs to decide what happens to older unfinished visits.

## Doctor management and visit history

The `create_doctor_account` function inserts the doctor and its `DOCTOR` account together. `clinic_app` can execute this function, update the doctor’s management columns, and read visit history through the Admin API. It has no generic staff-account insert or update grant. The history index orders by doctor, clinic date and visit ID. Deactivation preserves the doctor, account, counters, and visit rows. See the [Admin API](admin-api.md).

The patient information model remains a per-visit snapshot. There is no persistent patient profile or cross-visit identity. A future profile can add a nullable link from visit snapshots. An explicit staff linking workflow would preserve original details and avoid automatic merges by name or phone number.

## Public view and effective database privileges

Bootstrap reserves `display_reader` with NOLOGIN. V3 gives it schema USAGE and view SELECT. An administrator activates the login separately. The view owner has column-limited operational reads and lacks access to patient details, staff credentials and migration history.

| Principal | Ownership and grants |
| --- | --- |
| Schema/migration owner | Owns the private and display schemas and migration history. V3 and V5 temporarily assume the view owner's role to create or update the public view. The one-shot admin command also uses this identity. Migration credentials stay outside runtime pools. |
| Staff runtime login | Receives only the table, column and sequence privileges needed by staff services. Owns no schema or view. |
| Display view owner | Dedicated NOLOGIN role owns the view, with private schema USAGE and SELECT on just the doctor identification and operational visit columns required by its query. No access to visit_details, staff_account or patient data. |
| display_reader | Separate LOGIN. Grant database CONNECT, display schema USAGE and SELECT on display.queue_board only for application data. No private schema access, ownership, CREATE, write grants, elevated attributes or membership allowing elevation to staff, view-owner or migration roles. |

The view uses owner-checked base-table permissions and a security barrier. It projects doctor ID, public label, nullable current number and up to three ordered waiting numbers. The SQL date uses the confirmed `Asia/Kolkata` zone and the statement clock. If any doctor has an earlier-date unfinished visit, the view returns null queue numbers for every row. For an eligible doctor with no waiting patients, the array is empty. [Public queue API](public-queue-api.md) · [PostgreSQL 17 CREATE VIEW](https://www.postgresql.org/docs/17/sql-createview.html)

Audit effective privileges including PUBLIC, inherited memberships, callable privileged routines and default grants for future objects. Revoke broad application schema, table and routine grants and CREATE in shared schemas from PUBLIC as needed. Keep the reader's search path restricted to trusted schemas and qualify application object names. Use separate credentials from connection creation onward. The [architecture blueprint](architecture.md) specifies Spring wiring and failure behavior.

**Evidence required before claiming isolation.** During Phase 3, check the reserved role's effective privileges and exercise the view owner's column grants and private table denials. Once the board is approved, connect as the actual display login. Verify its identity and successful view read, denied direct reads of visit_details, visit and staff_account, denied writes and failed SET ROLE to privileged principals. Test the HTTP route with real pools, including loss of SELECT on the view. Verify the anonymous response with distinctive synthetic patient data. Repeat privilege checks after schema or grant changes.
