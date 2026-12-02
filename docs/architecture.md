# Architecture blueprint

**Status.** The modular monolith, technology stack and deployment target are confirmed. Module names, API contracts, connection pools and polling below are proposed implementation decisions. [Requirements](requirements.md) records assumptions and open clinic policy.

```mermaid
flowchart LR
  Browser["React · Front Desk / Doctor / Display"] -->|HTTPS| Proxy["Nginx on EC2"]
  Proxy -->|static assets| Build["Vite build"]
  Proxy -->|/api| App["Spring Boot · one JAR in one container"]
  App -->|staff pool| Private["PostgreSQL · private tables"]
  App -->|display pool| View["Same database · display view"]
```

Nginx serves the React build and forwards API requests to Spring. RDS hosts the production database. GitHub Actions will build, verify and deploy approved releases. Deployment configuration belongs to a later phase.

## Internal responsibilities

| Module | Owns | Boundary |
| --- | --- | --- |
| Identity | Staff credentials, role and doctor association | Authenticates with BCrypt and issues JWTs. Spring Security validates signature, expiry and intended issuer/audience before protected handlers use the principal. |
| Queue | Doctor directory, visit registration, allocation, transitions and staff activity | Java services own the transactions. Derive doctor identity from the principal. Scope every doctor read and conditional update by that identity. Front Desk selects a doctor only when registering. |
| Admin | Doctor management and operational visit history | The staff datasource executes a function limited to `DOCTOR` account creation. Admin history reads operational visit fields. Initial admin provisioning runs separately in the same JAR under the migration identity. |
| Display | Anonymous snapshot and its public DTO | Dedicated reader against one view. It has no dependency on staff services, entities or repositories. |

Organize controllers, request/response DTOs, services, repositories and entities inside their owning module. Use a shared exception handler and security configuration. Public and staff features can ship in one JAR, while the database still evaluates their queries under different users.

## Proposed REST contracts

Paths below are relative to `/api`. Use constructor injection, Bean Validation and explicit response DTOs. Derive dates and event times on the server.

Phase 4 implements staff login and role checks for the documented staff routes. Each protected request verifies the JWT and compares its immutable account ID, role and doctor association with the current staff account. See [staff authentication](staff-authentication.md) for the issued claims, error contract and revocation behavior.

Phase 5 implements the six staff queue routes using the existing staff datasource and Spring JDBC for PostgreSQL allocation and row locks. The [queue API](queue-api.md) specifies response fields, conflict codes and the temporary safeguard for earlier unfinished visits.

The [Admin API](admin-api.md) manages doctors and reads bounded operational history. Registration takes a shared lock on the active doctor row to keep concurrent registrations possible. Deactivation and doctor queue actions take an exclusive non-key lock on the same row. Under that lock deactivation refuses unfinished visits. An older JWT generation cannot perform a queue mutation after deactivation and reactivation.

| Method and path | Caller | Inputs and result |
| --- | --- | --- |
| POST /auth/login | Anonymous | Staff login and password → access token and role; generic failure on invalid credentials. |
| GET /front-desk/doctors | Front Desk | Doctor identifiers and display labels for the selector. |
| POST /front-desk/visits | Front Desk | Name, age, mobile and doctor ID → 201 with visit ID, doctor, number and registration time. Reject caller-assigned numbers. |
| GET /front-desk/visits/today | Front Desk | Registrations for the clinic date, patient details, doctor, number, state and event times. |
| GET /doctor/queue | Doctor | Own current visit and ordered waiting visits. Server selects the queue for the authenticated doctor. |
| POST /doctor/queue/call-next | Doctor | Call the next waiting visit under lock. Return updated current visit. |
| POST /doctor/queue/current/{visitId}/done | Doctor | Complete the expected current visit under lock. Return completion confirmation. |
| GET /public/queue | Anonymous | List of doctor identification, nullable current number and up to three upcoming numbers. Empty doctors remain visible. |

Permit only the stated anonymous method/path pairs, enforce roles for the protected routes and deny unmatched API routes. Use 400 for invalid input, 401 for failed authentication, 403 for a disallowed role, 404 for a visit outside the caller's visible scope and 409 for an invalid transition or empty call. Map a failed display read to 503. Use a common error DTO with a stable code and safe message. Keep patient details, SQL, tokens and stack traces out of errors and logs.

## Public read path and trust boundary

1. Keep the existing Spring Boot staff datasource and its JPA, JDBC and transaction bindings. Add the qualified, non-default `displayDataSource` with separate environment-supplied credentials for `display_reader`. The migration credential belongs outside the running application.
2. Construct a dedicated JDBC reader using only the qualified display pool. A single parameter-free, schema-qualified SELECT reads named columns of `display.queue_board`. It needs no JPA entity manager or staff transaction. The controller depends solely on this reader through the display service. Map its result to the public DTO. Browser parameters cannot choose a pool, relation, column or doctor query.
3. Use the least-privileged view owner and explicit grants in the [database design](database-design.md). The display pool verifies both PostgreSQL identities on each physical connection. A bounded startup probe checks the view. Missing credentials, grant failures or an unavailable pool return a safe 503 from the public endpoint. See [public queue API](public-queue-api.md).
4. Verify the wiring with PostgreSQL and the real application context. With synthetic visits present, inspect the public JSON including errors. From the display pool prove that the view succeeds, private reads and writes fail, and switching to the staff role fails. Revoke view access in an isolated test and confirm that the endpoint fails. Review module dependencies for accidental staff repository injection.

Both credentials reside in one process. This design limits what SQL from the public reader can access. Compromise of the entire application process could expose staff credentials. The separate pool adds connection and credential-management overhead while preserving the confirmed single deployable.

## Refresh, ownership and time

Start with polling every few seconds. One snapshot request can cover all doctors, avoiding per-doctor request bursts. Poll again after completion of the prior request, show stale data explicitly on failure, and prevent HTTP caching from masking changes. Measure commit-to-screen delay before choosing the final interval.

Use one application configuration setting for the clinic timezone, configured to the IANA ID `Asia/Kolkata`. Resolve and validate it centrally. The queue service derives the business date from the captured UTC registration instant before choosing the daily counter. Today's registration report derives the current business date using that same setting. Keep API event timestamps as UTC instants and use the centrally configured zone for clinic-local presentation. Any client that formats timestamps should receive the zone from application configuration so formatting stays consistent across workstations.

The staff queue and public display use the same clinic calendar. While Q2 is open, the staff queue blocks the affected doctor's operations and the display returns a board-wide 409 when any doctor has an earlier unfinished visit. The [database design](database-design.md) describes the safeguards.
