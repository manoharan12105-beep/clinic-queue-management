# Staff queue API

Authenticate through `POST /api/auth/login` and send the resulting token in the `Authorization: Bearer <token>` header. Front Desk routes require `FRONT_DESK`. Doctor routes require `DOCTOR` and use the doctor ID from the authenticated principal. Patient-bearing responses use `Cache-Control: no-store`.

## Front Desk

| Request | Success response |
| --- | --- |
| `GET /api/front-desk/doctors` | `200` with doctor summaries `{doctorId, displayLabel}` ordered by label and ID. All provisioned doctors are valid registration targets. |
| `POST /api/front-desk/visits` | `201` with `{visitId, doctor, queueNumber, clinicDate, state, registeredAt}`. The doctor field is a doctor summary and the initial state is `WAITING`. |
| `GET /api/front-desk/visits/today` | `200` with `{clinicDate, visits}`. Each visit contains the registration fields plus `patientName`, `age`, `mobile`, `calledAt` and `doneAt`. Order is by registration time, then visit ID. |

Example registration body with synthetic patient information:

```json
{"patientName":"Synthetic patient","age":32,"mobile":"+000123","doctorId":1}
```

Use the ID returned by the doctor list. The body accepts exactly these four fields. Name and mobile are nonblank strings, age is a nonnegative integer and doctor ID is a positive integer. The server assigns the queue number and clinic date. Registration, counter allocation and patient details commit in one transaction. After an ambiguous timeout, consult today's list before resubmitting because another submission can create a separate visit.

The Front Desk registration form shows the queue number, doctor, waiting status, clinic date and registration time after a confirmed `201`. For local or deployed builds, `VITE_CLINIC_TIMEZONE` controls the browser's time display and defaults to `Asia/Kolkata`. Keep it aligned with the backend's `clinic.timezone`. After a lost response, the form preserves the draft and lets staff refresh today's list before deciding whether to submit again.

The daily list displays the server's clinic date and registration order. It refreshes on entry, after successful registration, when the tab becomes visible, at clinic midnight, and on request. While visible, it starts the next timed refresh 15 seconds after the last read settles. Set `VITE_DAILY_VISITS_REFRESH_MS` at build time to change this interval. If a refresh fails, the browser retains the last successful current-day snapshot and labels it stale. At clinic midnight it hides the previous day's snapshot while awaiting the new day.

## Doctor

| Request | Success response |
| --- | --- |
| `GET /api/doctor/queue` | `200` with `{clinicDate, current, waiting}`. Current is nullable and waiting is ordered by queue number. |
| `POST /api/doctor/queue/call-next` | `200` with the newly called visit. No request body. |
| `POST /api/doctor/queue/current/{visitId}/done` | `200` with `{visitId, queueNumber, state, registeredAt, calledAt, doneAt}`. No request body. |

Doctor visit fields are `visitId`, `queueNumber`, `clinicDate`, `state`, `patientName`, `age`, `registeredAt`, `calledAt` and `doneAt`. The waiting and current fields use this same shape. Dates use `YYYY-MM-DD` in the clinic timezone. Timestamps are UTC ISO 8601 values. Lifecycle events that have yet to occur have null timestamps.

The Doctor Dashboard calls `GET /api/doctor/queue` without a doctor ID. It keeps the server's waiting order and displays times in `Asia/Kolkata`. The frontend reads the raw responses so `visitId` values can be preserved exactly as positive decimal strings across the full Java `long` range. Mark Done sends the exact identifier from the accepted current visit in the request path.

The dashboard refreshes on entry, on request, on tab return, and at clinic midnight. Polling pauses during mutations and resumes five seconds after the next queue read settles in a visible tab. A successful mutation shows the server's acknowledgement and refreshes the full queue. A failed read leaves the last successful same-day snapshot visible with a stale warning and disables queue actions. After an uncertain mutation outcome, the dashboard refreshes and requires the doctor to review a fresh queue before taking another action. It never replays the POST automatically. A policy block clears queue and patient information from the screen and leaves Refresh and Sign out available.

The provisional safeguard returns `QUEUE_POLICY_PENDING` on all three doctor routes if any of that doctor's earlier-date visits are still `WAITING` or `CALLED`. The existing visits retain their original states and times. Front Desk registration and today's list continue to use the current `Asia/Kolkata` business date. End-of-day handling remains open.

## Errors

| Status | Codes |
| --- | --- |
| 400 | `INVALID_REQUEST` for malformed or invalid input |
| 401 / 403 | `UNAUTHORIZED` or `FORBIDDEN` |
| 404 | `DOCTOR_NOT_FOUND` for an unknown registration doctor. `VISIT_NOT_FOUND` for an absent visit or one outside the caller's doctor scope. |
| 409 | `QUEUE_EMPTY`, `PATIENT_ALREADY_CALLED`, `INVALID_VISIT_STATE` or `QUEUE_POLICY_PENDING` |
| 503 | `DATABASE_UNAVAILABLE` |

Use a disposable PostgreSQL 17 instance with V1 and V2 applied to run both staff integration suites. The [staff authentication guide](staff-authentication.md#postgresql-integration-suite) documents the test database setup and Maven command. The queue suite exercises real HTTP requests and checks PostgreSQL lock waits and rollback state.
