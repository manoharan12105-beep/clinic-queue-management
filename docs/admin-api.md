# Admin API

The Admin workspace is `/admin/doctors` and signs in at `/admin/login` through the shared `POST /api/auth/login` endpoint. See [deployment](deployment.md#apply-admin-migrations-and-provision-the-initial-admin) for initial provisioning. Each route below requires an `ADMIN` bearer token. The admin role does not inherit Front Desk or Doctor access. Responses use `Cache-Control: no-store`.

| Method and path | Request and result |
| --- | --- |
| `GET /api/admin/doctors` | `200` with active and inactive doctors, ordered by display label and ID. |
| `POST /api/admin/doctors` | `displayLabel`, `login`, `password` → `201` with the created doctor and a `Location` header. The doctor and its `DOCTOR` account are created in one transaction. |
| `GET /api/admin/doctors/{id}` | `200` with the doctor’s details. |
| `PATCH /api/admin/doctors/{id}` | `displayLabel` → `200` with the updated doctor. |
| `PATCH /api/admin/doctors/{id}/status` | Boolean `active` → `200` with the resulting doctor. Sending its current status is idempotent. |
| `GET /api/admin/doctors/{id}/visit-history` | `200` with `page`, `size`, `hasNext`, and `visits`. Supply inclusive clinic dates `from` and `to` in `YYYY-MM-DD`. The maximum range is 90 calendar days. `page` defaults to `0` and is capped at `1000`. `size` defaults to `25` and accepts `1`–`100`. |

Doctor responses contain `doctorId` as a decimal string, `displayLabel`, `login` (nullable for existing doctors without a staff account), and `active`. Labels are limited to 120 characters. Logins are case-sensitive, at most 128 characters, require a unique value, and cannot contain control characters or surrounding whitespace. Display labels may be shared. An initial password must have at least 12 characters and at most 72 UTF-8 bytes. Passwords and hashes are omitted from responses.

`401 UNAUTHORIZED` means bearer authentication is required. `403 FORBIDDEN` means another staff role was authenticated. `400 INVALID_REQUEST` covers invalid data, ranges, or pagination. `404 DOCTOR_NOT_FOUND` covers unknown doctor IDs. `409 DUPLICATE_LOGIN` preserves the existing account and rolls back the doctor insert. `409 DOCTOR_HAS_UNFINISHED_VISITS` blocks deactivation when any `WAITING` or `CALLED` visit exists, including visits from earlier dates.

An inactive doctor disappears from the registration directory and public display. Sign-in is denied and tokens from before deactivation remain invalid after reactivation. The existing queue policy remains in effect. The visit-history endpoint includes inactive doctors and returns operational fields only: `clinicDate`, `queueNumber`, `state`, `registeredAt`, `calledAt`, and `doneAt`, newest clinic date first with a stable visit order inside each date. It omits patient details and visit identifiers. Deactivation retains the doctor account and all existing visit records.
