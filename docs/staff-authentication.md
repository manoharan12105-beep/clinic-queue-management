# Staff authentication

Set `CLINIC_JWT_SECRET_BASE64` to standard Base64 encoding of at least 32 cryptographically random bytes. Generate a separate key for each environment. For local use, generate a value in a private PowerShell session and put it in the ignored `.env`. For other environments, inject it from the deployment secret store. Missing, invalid and undersized keys prevent backend startup.

```powershell
$clinicJwtBytes = [byte[]]::new(32)
[System.Security.Cryptography.RandomNumberGenerator]::Fill($clinicJwtBytes)
[Convert]::ToBase64String($clinicJwtBytes)
```

After applying the [database migrations](database-setup.md), provision the first administrator with the [one-shot command](deployment.md#apply-admin-migrations-and-provision-the-initial-admin). Supply `ADMIN_USERNAME` and `ADMIN_PASSWORD` privately. The command uses BCrypt and preserves the password of an existing matching admin. Admins create doctor accounts through the [Admin API](admin-api.md). A privileged database operator can provision Front Desk accounts with an approved BCrypt tool and a private password prompt. Store the resulting hash in `clinic_private.staff_account.password_hash`. `ADMIN` and `FRONT_DESK` accounts have a null `doctor_id`.

## API

Send JSON with `login` and `password` to `POST /api/auth/login`. Logins match exactly. Passwords that exceed BCrypt's 72-byte UTF-8 limit return `400 INVALID_REQUEST`. Success returns `200` with `accessToken`, `tokenType` (`Bearer`), `expiresIn` (900 seconds), and `role` (`FRONT_DESK`, `DOCTOR`, or `ADMIN`). Send the token as `Authorization: Bearer <accessToken>` on protected requests and use HTTPS outside local development.

| Status | Error code |
| --- | --- |
| 400 | `INVALID_REQUEST` for malformed login JSON or invalid fields |
| 401 | `INVALID_CREDENTIALS` for an unknown login or incorrect password, with the same message |
| 401 | `UNAUTHORIZED` for missing or invalid authentication, including an account mismatch |
| 403 | `FORBIDDEN` for an authenticated request without route access |
| 503 | `DATABASE_UNAVAILABLE` if account lookup or the health query fails |

The response error DTO contains `code` and `message`. Anonymous access is limited to `POST /api/auth/login`, `GET /api/health` and `GET /api/public/queue`. See the [staff queue API](queue-api.md) and [public queue API](public-queue-api.md).

## Staff sign-in in the frontend

Run `npm run dev` from `frontend`. Use `/login` with a `FRONT_DESK` account, `/doctor/login` with a `DOCTOR` account, and `/admin/login` with an `ADMIN` account. All forms use the same login API. Each protected workspace requires its own role.

The browser keeps the bearer token in memory and sends it only to the allowlisted staff requests for the active role. Reloading the page requires signing in again. Sign-out clears the browser session and returns staff to their role’s sign-in page. A protected `401` prompts sign-in again. A protected `403` reports that access was denied.

Run `npm test` from `frontend` for the frontend authentication, registration, and daily visits checks. They use synthetic accounts and controlled API responses. See the [staff queue API](queue-api.md#front-desk) for the Front Desk refresh behavior.

## Account checks and revocation

The API signs HS256 access tokens with issuer `clinic-queue` and audience `clinic-queue-api`. The subject is the immutable staff account database ID. A doctor token carries a positive `doctor_id`. Front Desk and Admin tokens omit it. On each protected request, the API checks the signature, claims and expiry, then reads the current account from PostgreSQL. For doctors it also checks active status and token version. Existing doctor tokens without `doctor_token_version` are treated as version zero. Deactivation increments the stored version, invalidating earlier tokens even after reactivation. The server stores no session.

A role change, doctor reassignment or account deletion leaves the signature of an already-issued JWT intact. The next protected request is rejected if the account no longer exists or its role or doctor assignment differs. A request already authenticated may finish with its snapshot. There is no per-token revocation list. An otherwise matching token can be replayed until its 15-minute expiry, including after a password change or if a previous role and doctor assignment are restored. That is the maximum stale-authorization window for cases the account check cannot distinguish. Replacing the signing key on all running instances invalidates every token issued with the old key and staff must sign in again.

## PostgreSQL integration suite

Use a fresh disposable PostgreSQL container with database name `clinic_auth_verify`, the standard `postgres` administrator, and a random loopback port. For these staff tests only, use the disposable container's trust authentication as in the [database verification setup](database-setup.md). Run bootstrap and Flyway through V5 and remove the temporary migration privileges. From `backend`, run:

```powershell
$env:CLINIC_AUTH_TEST_DB_URL = 'jdbc:postgresql://127.0.0.1:<port>/clinic_auth_verify'
$env:MAVEN_OPTS = "$env:MAVEN_OPTS -Duser.timezone=UTC"
.\mvnw.cmd -B verify
```

The suites create synthetic accounts and visits and temporarily remove selected test runtime privileges to verify failure and rollback handling. Use a fresh container for another run. Without the test URL, Maven reports these database integration suites as skipped.
