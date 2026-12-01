# PostgreSQL database design

**Status.** Proposed logical model for R01–R07. Constraints and grants below are design and verification targets. The [requirements register](requirements.md) confirms Asia/Kolkata as the clinic timezone and keeps end-of-day handling open.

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
| doctor | id, display_label | Require a nonblank public identification label. |
| staff_account | id, unique login, password_hash, role, nullable unique doctor_id FK → doctor | Roles are FRONT_DESK and DOCTOR. A doctor account requires a doctor_id and a Front Desk account has none. Store BCrypt hashes. |
| queue_day | doctor_id FK → doctor, clinic_date (date), last_number (integer) | Composite PK (doctor_id, clinic_date). Require a positive last_number. Create the row on first allocation. |
| visit | id, doctor_id, clinic_date, queue_number, state, registered_at, nullable called_at and done_at | Composite FK (doctor_id, clinic_date) → queue_day. Unique (doctor_id, clinic_date, queue_number). Positive queue_number. |
| visit_details | visit_id PK and FK → visit, patient_name, age, mobile | One registration snapshot per visit. Store mobile as text to preserve prefixes and leading zeroes. Require nonblank name and mobile and a nonnegative integer age. Do not infer patient identity from a phone number. |

Create visit and details together in the registration transaction. The shared key prevents multiple details rows per visit; the service ensures every successful registration has one. Separating the sensitive snapshot lets the view owner operate without reading patient fields. It also preserves age as registered without a speculative longitudinal patient registry.

**Lifecycle checks.** Store registration, call and completion times as UTC instants in PostgreSQL `timestamptz` columns. Convert to Asia/Kolkata for clinic-local display. WAITING requires absent called_at and done_at. CALLED requires called_at only. DONE requires both. Require registered_at ≤ called_at ≤ done_at whenever the corresponding values exist. Guard the direction of transitions in conditional service updates. A partial unique index on doctor_id where state = CALLED enforces at most one current patient across dates. Revisit the lifecycle if the clinic selects a closure policy requiring a distinct disposition.

**Access indexes.** The unique queue key supports lookup by doctor and registration date. For Call Next, index (doctor_id, clinic_date, queue_number) for WAITING rows. For today's front-desk activity, index (clinic_date, registered_at, id) for deterministic ordering. Validate these choices using representative data and query plans.

## Allocation and transitions

1. At registration, capture one server instant, derive `clinic_date` using the centralized clinic timezone setting configured to `Asia/Kolkata`, and validate the selected doctor. Use that instant for `registered_at` and that date for allocation even if the transaction commits after local midnight. In one staff transaction, insert a queue_day with last_number = 1. On composite-key conflict increment the stored last_number and use RETURNING to obtain the assigned value. PostgreSQL serializes conflicting allocations on that key. Separate doctors and dates have independent counters. [PostgreSQL INSERT](https://www.postgresql.org/docs/current/sql-insert.html)
2. Insert the WAITING visit and private details in the same transaction. Return confirmation after commit. If the details insert fails, the counter and visit roll back together. A timeout after commit is ambiguous to the client. Avoid automatically replaying registration; uniqueness of numbers does not deduplicate patient submissions.
3. For Call Next and Done, acquire a row lock on the authenticated doctor's doctor row first. Re-read current state under the lock. For a call, require no current patient and select the lowest eligible waiting number within the active queue. For Done, require the expected visit ID, owner and CALLED state. Set the transition timestamp after acquiring the lock. Commit before returning. A second concurrent action sees the committed result and cannot silently complete a different patient.

Registration date stays attached to the original event. Today's registration report filters `clinic_date` using the current Asia/Kolkata business date, even if service finishes later. Derive dates from the centralized setting independently of the database session timezone. Q2 must be resolved before implementing the active-queue query for waiting or already-called visits that cross the date boundary.

## Public view and effective database privileges

| Principal | Ownership and grants |
| --- | --- |
| Schema/migration owner | Creates the private and display schemas, tables, privileges and view. Its credentials are unavailable to runtime pools. |
| Staff runtime login | Receives only the table, column and sequence privileges needed by staff services. Owns no schema or view. |
| Display view owner | Dedicated NOLOGIN role owns the view, with private schema USAGE and SELECT on just the doctor identification and operational visit columns required by its query. No access to visit_details, staff_account or patient data. |
| display_reader | Separate LOGIN. Grant database CONNECT, display schema USAGE and SELECT on display.queue_board only for application data. No private schema access, ownership, CREATE, write grants, elevated attributes or membership allowing elevation to staff, view-owner or migration roles. |

The view uses PostgreSQL's default owner-checked base-table permissions. Give the reader access to the view while withholding access to the underlying relations. Build the view from doctor and visit with an explicit select list. Start from doctor to preserve empty queues. For each doctor select the current number and an ordered collection of at most three eligible WAITING numbers. Expose only doctor ID, public label, nullable current number and upcoming numbers. The view's date eligibility must follow the centrally configured clinic calendar and the eventual Q2 decision. [PostgreSQL CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html)

Audit effective privileges including PUBLIC, inherited memberships, callable privileged routines and default grants for future objects. Revoke broad application schema, table and routine grants and CREATE in shared schemas from PUBLIC as needed. Keep the reader's search path restricted to trusted schemas and qualify application object names. Use separate credentials from connection creation onward. The [architecture blueprint](architecture.md) specifies Spring wiring and failure behavior.

**Evidence required before claiming isolation.** Connect as the actual display login. Verify its identity and successful view read, denied direct reads of visit_details, visit and staff_account, denied writes and failed SET ROLE to privileged principals. Test the HTTP route with real pools, including loss of SELECT on the view. Verify the anonymous response with distinctive synthetic patient data. Repeat privilege checks after schema or grant changes. No database has been provisioned in Phase 1.
