# Staff authentication

Set `CLINIC_JWT_SECRET_BASE64` to standard Base64 encoding of at least 32 cryptographically random bytes. Generate a separate key for each environment. For local use, generate a value in a private PowerShell session and put it in the ignored `.env`. For other environments, inject it from the deployment secret store. Missing, invalid and undersized keys prevent backend startup.

```powershell
$clinicJwtBytes = [byte[]]::new(32)
[System.Security.Cryptography.RandomNumberGenerator]::Fill($clinicJwtBytes)
[Convert]::ToBase64String($clinicJwtBytes)
```

Provision staff through a privileged database operator after applying the [database migrations](database-setup.md). Use an approved local BCrypt tool to hash the password from a private prompt. Store only the resulting BCrypt hash in `clinic_private.staff_account.password_hash`. Create or look up the doctor record first for a `DOCTOR` account and set its `doctor_id`. Leave `doctor_id` null for `FRONT_DESK`. The runtime role reads these accounts.

## API

Send JSON with `login` and `password` to `POST /api/auth/login`. Logins match exactly. Passwords that exceed BCrypt's 72-byte UTF-8 limit return `400 INVALID_REQUEST`. Success returns `200` with `accessToken`, `tokenType` (`Bearer`), `expiresIn` (900 seconds), and `role` (`FRONT_DESK` or `DOCTOR`). Send the token as `Authorization: Bearer <accessToken>` on protected requests and use HTTPS outside local development.

| Status | Error code |
| --- | --- |
| 400 | `INVALID_REQUEST` for malformed login JSON or invalid fields |
| 401 | `INVALID_CREDENTIALS` for an unknown login or incorrect password, with the same message |
| 401 | `UNAUTHORIZED` for missing or invalid authentication, including an account mismatch |
| 403 | `FORBIDDEN` for an authenticated request without route access |
| 503 | `DATABASE_UNAVAILABLE` if account lookup or the health query fails |

The response error DTO contains `code` and `message`. Anonymous access is limited to `POST /api/auth/login`, `GET /api/health` and `GET /api/public/queue`. See the [staff queue API](queue-api.md) and [public queue API](public-queue-api.md).

## Staff sign-in in the frontend

Run `npm run dev` from `frontend`. Use `/login` with a provisioned `FRONT_DESK` account or `/doctor/login` with a provisioned `DOCTOR` account. Both forms use the same login API. The Doctor Dashboard at `/doctor` displays the authenticated staff login and that doctor's queue. Each protected workspace requires its own role.

The browser keeps the bearer token in memory and sends it only to the allowlisted staff requests for the active role. Reloading the page requires signing in again. Sign-out clears the browser session and returns staff to their role’s sign-in page. A protected `401` prompts sign-in again. A protected `403` reports that access was denied.

Run `npm test` from `frontend` for the frontend authentication, registration, and daily visits checks. They use synthetic accounts and controlled API responses. See the [staff queue API](queue-api.md#front-desk) for the Front Desk refresh behavior.

## Account checks and revocation

The API signs HS256 access tokens with issuer `clinic-queue` and audience `clinic-queue-api`. The subject is the immutable staff account database ID. A doctor token carries a positive `doctor_id`. A Front Desk token omits it. On each protected request, the API checks the signature, claims and expiry, then reads the current account ID, role and doctor association from PostgreSQL. It uses the verified account as the principal for role checks and doctor scope. The request supplies no authorization identity. The server stores no session.

A role change, doctor reassignment or account deletion leaves the signature of an already-issued JWT intact. The next protected request is rejected if the account no longer exists or its role or doctor assignment differs. A request already authenticated may finish with its snapshot. There is no per-token revocation list. An otherwise matching token can be replayed until its 15-minute expiry, including after a password change or if a previous role and doctor assignment are restored. That is the maximum stale-authorization window for cases the account check cannot distinguish. Replacing the signing key on all running instances invalidates every token issued with the old key and staff must sign in again.

## PostgreSQL integration suite

Use a fresh disposable PostgreSQL 17 container with database name `clinic_auth_verify`, the standard `postgres` administrator, and a random loopback port. For these staff tests only, use the disposable container's trust authentication as in the [database verification setup](database-setup.md). Run bootstrap and Flyway through at least V2 against that database. From `backend`, run:

```powershell
$env:CLINIC_AUTH_TEST_DB_URL = 'jdbc:postgresql://127.0.0.1:<port>/clinic_auth_verify'
$env:MAVEN_OPTS = "$env:MAVEN_OPTS -Duser.timezone=UTC"
.\mvnw.cmd -B verify
```

The suites create synthetic accounts and visits and temporarily remove selected test runtime privileges to verify failure and rollback handling. Use a fresh container for another run. Without the test URL, Maven reports these database integration suites as skipped.
