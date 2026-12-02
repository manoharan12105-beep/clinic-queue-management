# Public queue API

`GET /api/public/queue` is anonymous. It returns identification and queue numbers for active doctors only. Each response uses `Cache-Control: no-store`.

```json
{
  "doctors": [
    {"doctorId": 12, "doctorLabel": "Dr. Rao", "currentNumber": 4, "upcomingNumbers": [5, 6, 7]},
    {"doctorId": 19, "doctorLabel": "Dr. Mehta", "currentNumber": null, "upcomingNumbers": []}
  ]
}
```

Doctors are ordered by ID, and waiting numbers are in ascending order. The board uses the `Asia/Kolkata` business date. An earlier-date `WAITING` or `CALLED` visit for any doctor results in a board-wide `409 QUEUE_POLICY_PENDING` with only the generic error body. Inside the view, a SQL null array signals that safeguard. An empty array represents an eligible doctor with no waiting patients. The route is read-only. Earlier visits retain their state pending Q2.

Missing configuration, connection errors and view permission errors return `503 DISPLAY_UNAVAILABLE` with a generic error body. A client can poll once every two to three seconds after the previous request completes and back off on repeated failures. A 409 carries no queue numbers.

The browser polls 2.5 seconds after each successful read while the display tab is visible. It cancels and pauses polling while hidden and requests a fresh board on return. A policy conflict clears the board and receipt time with a 10-second retry. An unavailable or invalid response clears the board, keeps the last successful browser receipt time, and retries after 5, 10 and then 15 seconds. Clinic midnight clears both the board and receipt time and starts a fresh read when visible. The browser applies the same date check after a read settles and when a hidden tab becomes visible.

Open `/display` for the waiting-room board. Each doctor's card shows the current call and the next queue numbers in server order. The page distinguishes an empty feed, a paused feed and an unavailable feed. It displays the last successful browser receipt in clinic time when available. Screen readers receive feed status changes, and number highlights respect the device's reduced-motion preference.

At 1920×1080, a four-doctor board uses two columns and two rows. Each card places the current call beside the upcoming numbers and gives the doctor label the full card width.

## Configure the display reader

Apply V3 and run the migration role cleanup first. Where display login activation is authorized, connect as the provisioning administrator in psql. Use `\password display_reader` to set a dedicated password through a private prompt, then enable the login and allow access to the clinic database:

```sql
ALTER ROLE display_reader LOGIN;
SELECT format('GRANT CONNECT ON DATABASE %I TO display_reader', current_database()) \gexec
```

Supply `CLINIC_DISPLAY_DB_URL` for the same clinic database and `CLINIC_DISPLAY_DB_PASSWORD` through private configuration. Keep credentials out of the URL. The backend fixes the username to `display_reader` and rejects a connection unless both `session_user` and `current_user` match it. The pool has at most two connections. Connection acquisition and JDBC query execution each have a two-second timeout. PostgreSQL JDBC also bounds socket reads and cancellation requests so an unresponsive server can produce a safe API error. A bounded startup probe logs unavailability without stopping the staff application. The display path has no staff connection fallback. The SQL uses `Asia/Kolkata` and the backend enables the display pool only when `clinic.timezone` agrees.

## Verify on disposable PostgreSQL

Use the [staff integration setup](staff-authentication.md#postgresql-integration-suite) with V5 applied and temporary migration grants removed. Activate the test reader and set `CLINIC_DISPLAY_TEST_PASSWORD` privately in the Maven process environment. In the disposable database's `pg_hba.conf`, place `host clinic_auth_verify display_reader all scram-sha-256` before its broader trust rule and reload PostgreSQL configuration. Run `mvnw verify` with both `CLINIC_AUTH_TEST_DB_URL` and the test password. The display suite exercises the real reader login, inactive doctor filtering, the HTTP projection, permission denials, policy conflicts, outage handling and a blocked query timeout.

Use the reader login to inspect the poll query with `EXPLAIN (ANALYZE, BUFFERS)` on representative completed history and active queues. The backend performs one parameter-free view SELECT per poll. Login validation runs when a new physical connection is opened.
