# Clinic Queue Management System

A small-clinic application that connects patient registration, consultation queues and a public waiting-room display. Front Desk registers a visit and gives the patient a queue number. The doctor calls that number from a private workspace, and the waiting-room board updates so patients can follow the queue.

## Clinic workflows

| Workspace | What people can do |
| --- | --- |
| **Front Desk** (`/login`) | Register a patient with their name, age, mobile number and selected doctor. The app confirms the doctor's name and assigned number. Today's list shows each visit's status and registration, call and completion times. |
| **Doctor** (`/doctor/login`) | See the current patient and the waiting list for the signed-in doctor. Select **Call Next** to call the lowest waiting number and **Mark Done** to complete the current visit. Each doctor can have one called visit at a time. |
| **Waiting-room display** (`/display`) | Open the board without signing in. It shows each active doctor's public label, the number currently called and up to three upcoming numbers. While visible, the board polls about every 2.5 seconds after a successful update. Patient details stay private. |
| **Admin** (`/admin/login`) | Create doctor accounts, edit public labels, change active status and review a doctor's visit history by date range. History includes queue numbers, states and event timestamps. A doctor with unfinished visits cannot be deactivated. |

## How the queue works

- **Numbers are assigned per doctor and clinic date.** Two doctors can each have a number 1 on the same day. PostgreSQL serializes updates to each daily counter. The counter update, visit and patient details commit together, so concurrent registrations for the same doctor receive distinct numbers.
- **A visit moves from Waiting to Called to Done.** The backend checks the expected state and records each transition time. Patient details are stored with each visit as entered at registration.
- **The clinic day follows `Asia/Kolkata`.** Registration time determines the clinic date used for numbering and today's activity. Event timestamps are stored as UTC instants and shown in clinic-local time. The clinic still needs to decide how to handle unfinished visits at midnight. Until then, an earlier unfinished visit pauses the affected doctor's queue and temporarily makes the public board unavailable, while Front Desk can continue registering visits for the new day.

## Architecture and data access

The React client uses Vite, React Router and Axios to call the REST API. The backend is a Java 21 Spring Boot modular monolith shipped as one JAR, with identity, queue, admin and display modules. PostgreSQL stores staff accounts, doctor records, daily counters, visit states and a separate snapshot of the patient details for each visit. Flyway manages the schema.

Spring Security enforces staff roles on the API, BCrypt hashes staff passwords and signed JWTs identify authenticated accounts. Doctor endpoints derive the doctor ID from the authenticated account for all queue reads and changes. The public API reads a restricted PostgreSQL view using a dedicated read-only login with no access to private application tables.

| Directory | Contents |
| --- | --- |
| [`frontend/`](frontend/) | React pages, workflow components, API clients and frontend tests |
| [`backend/`](backend/) | Spring Boot API, database migrations and PostgreSQL integration tests |
| [`docs/`](docs/) | Product requirements, design decisions, API contracts and setup guides |

## Run locally

You need Java 21, Node.js 22.12 or newer, npm and Docker with Compose. The Maven Wrapper downloads the pinned Maven version on first use.

1. From the repository root, copy `.env.example` to `.env`. Fill in `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD` for database initialization. Keep `CLINIC_DB_USER=clinic_app` and set a separate `CLINIC_DB_PASSWORD`. Set `CLINIC_JWT_SECRET_BASE64` before starting Spring. Keep the populated file local. [JWT setup](docs/staff-authentication.md)
2. Start PostgreSQL with `docker compose up -d --wait`. Follow the database guide to provision roles and apply migrations V1–V5. [Database setup](docs/database-setup.md)
3. Provision the first Admin and Front Desk accounts as described in the authentication guide. The Admin workspace can then create doctor accounts. To enable the waiting-room board, configure the separate display reader and set `CLINIC_DISPLAY_DB_URL` and `CLINIC_DISPLAY_DB_PASSWORD` in `.env`. [Staff provisioning](docs/staff-authentication.md) · [Display reader setup](docs/public-queue-api.md#configure-the-display-reader)
4. Start the backend and frontend in separate terminals from the repository root.

   **Backend (PowerShell)**

   ```powershell
   Set-Location backend
   $env:SPRING_PROFILES_ACTIVE = 'local'
   .\mvnw.cmd spring-boot:run
   ```

   **Frontend (PowerShell)**

   ```powershell
   Set-Location frontend
   npm.cmd ci
   npm.cmd run dev
   ```

   On macOS or Linux, run `SPRING_PROFILES_ACTIVE=local sh ./mvnw spring-boot:run` from `backend/` and use `npm` in place of `npm.cmd`.

5. Open `http://127.0.0.1:5173` and use the workspace paths above. The frontend defaults to `http://127.0.0.1:8080/api`. If you change the backend address, set `VITE_API_BASE_URL` in `frontend/.env.local`. If you change the frontend origin, add it to the backend's `CLINIC_CORS_ORIGINS`. Set `POSTGRES_PORT` in the root `.env` if the default database port is already in use.

## Tests and documentation

- Run `npm test` and `npm run build` from `frontend/` to check the UI and bundle.
- Run `.\mvnw.cmd verify` from `backend/` on Windows or `sh ./mvnw verify` on macOS or Linux. The PostgreSQL integration suites require a disposable database and test environment variables. They cover role checks, doctor ownership, concurrent registration, visit transitions and public database permissions. [Staff integration setup](docs/staff-authentication.md#postgresql-integration-suite) · [Display integration setup](docs/public-queue-api.md#verify-on-disposable-postgresql)
- Read the [requirements register](docs/requirements.md), [acceptance criteria](docs/product-requirements.md), [architecture blueprint](docs/architecture.md) and [database design](docs/database-design.md) for the product scope and engineering decisions.
- See the [queue API](docs/queue-api.md), [Admin API](docs/admin-api.md) and [public queue API](docs/public-queue-api.md) for endpoint contracts. Production setup is in the [deployment guide](docs/deployment.md).
