# Clinic Queue Management System

A modular application for patient registration, doctor queues and a public waiting-room display. See the [requirements](docs/requirements.md), [acceptance criteria](docs/product-requirements.md), [architecture](docs/architecture.md) and [database design](docs/database-design.md).

For the production images and isolated Compose rehearsal, see the [deployment guide](docs/deployment.md).

## Local development

Prerequisites are Java 21, Node.js 22.12 or newer, npm and a running Docker Engine with Compose. The Maven Wrapper downloads the pinned Maven distribution on first use.

### PostgreSQL

From the project root, copy `.env.example` to `.env`. Set `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD` for local database initialization. Set `CLINIC_DB_USER=clinic_app` and choose a separate strong `CLINIC_DB_PASSWORD` for the backend. Use simple database and administrator names. The default database port is 5432. Add `POSTGRES_PORT` to `.env` if you need another port. Keep the populated file local.

```powershell
Copy-Item .env.example .env
# Edit .env before starting Compose.
docker compose up -d --wait
docker compose ps
```

PostgreSQL listens on loopback and stores data in the Compose volume. Its initialization variables apply when that volume is first created. Use `docker compose down` to stop it while preserving data.

Run the [database setup and migration steps](docs/database-setup.md) before starting the backend. The database administrator provisions the roles once, and Flyway applies the versioned schema using a dedicated migration login.

### Backend

In a second terminal, from the project root:

```powershell
Set-Location backend
$env:SPRING_PROFILES_ACTIVE = 'local'
.\mvnw.cmd verify
.\mvnw.cmd spring-boot:run
```

On macOS or Linux, run `sh ./mvnw verify` and `SPRING_PROFILES_ACTIVE=local sh ./mvnw spring-boot:run` from `backend/`. The local profile reads the root `.env` from that working directory. It binds the backend to loopback and allows the default Vite loopback origins. Change `SERVER_PORT` or `CLINIC_DB_URL` with environment variables as needed.

`GET http://127.0.0.1:8080/api/health` returns 200 and `{"status":"UP"}` after a successful PostgreSQL query. It returns 503 with a generic error if the query fails. Staff authenticate through `POST /api/auth/login`. See the [queue API](docs/queue-api.md) for Front Desk registration and doctor workflows. Hibernate schema changes and SQL initialization are disabled.

Outside the local profile, supply `CLINIC_DB_URL`, `CLINIC_DB_USER` and `CLINIC_DB_PASSWORD` through the process environment. CORS defaults to an empty allowlist. Set `CLINIC_CORS_ORIGINS` to a comma-separated list of explicit origins only if the frontend is served separately. `LOG_LEVEL` defaults to `INFO`.

Set `CLINIC_JWT_SECRET_BASE64` in the local `.env` or the backend process environment before startup. See [staff authentication](docs/staff-authentication.md) for key setup, account provisioning and API verification.

Use `/admin/login` for the Admin doctor-management workspace after [applying V4 and V5 and provisioning the initial admin](docs/deployment.md#apply-admin-migrations-and-provision-the-initial-admin). See the [Admin API](docs/admin-api.md) for doctor status and visit-history behavior.

The [public queue API](docs/public-queue-api.md) uses a dedicated display database login. Set `CLINIC_DISPLAY_DB_URL` and `CLINIC_DISPLAY_DB_PASSWORD` after the reader is provisioned. With either setting absent, the public route returns a safe 503 and staff routes can start.

The backend JVM uses UTC for consistent JDBC startup across workstations. The confirmed clinic timezone for business dates, queue allocation and clinic-local display is `Asia/Kolkata` (UTC+05:30). The application design calls for one configurable timezone setting. End-of-day handling for unfinished visits remains open. [Clinic time policy](docs/requirements.md#confirmed-clinic-time-policy-q1)

### Frontend

In a third terminal, from the project root:

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Use `npm` in place of `npm.cmd` on macOS or Linux. Open `http://127.0.0.1:5173`. The connection panel requests the backend health endpoint on load and when you select **Check again**. Development defaults to `http://127.0.0.1:8080/api`. For another backend address, copy `frontend/.env.example` to `frontend/.env.local`, set `VITE_API_BASE_URL` to the API URL including `/api`, and restart Vite. Vite variables are public browser configuration. The production bundle defaults to the same-origin `/api` path. Run `npm.cmd run build` on Windows or `npm run build` elsewhere to check that bundle.

If port 5173 is occupied, pass an available port to Vite with `npm.cmd run dev -- --port 15173`. Set `CLINIC_CORS_ORIGINS` to the exact frontend origin, such as `http://127.0.0.1:15173`, in the backend terminal and restart Spring Boot.
