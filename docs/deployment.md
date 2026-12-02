# Production container packaging

NGINX serves the React build and proxies the same-origin API to one Spring Boot JAR. The deployment target is EC2 with RDS PostgreSQL. Locally, the `integration` profile adds a disposable PostgreSQL service. The [development workflow](../README.md#local-development) still uses root `compose.yaml`, Vite and the Spring `local` profile. Use `-f compose.production.yaml` for the packaged stack.

## Build the images

Run the commands from the repository root with Docker Compose v2 or later and a local Linux Docker Engine 28 or later. Before Engine 28, other hosts on the same L2 segment could reach a port published to loopback. Use an isolated host or network that blocks that traffic if an older engine is unavoidable. The preflight and readiness scripts use Node.js 22 or later on the host. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/#publishing-ports)

```powershell
docker build -t clinic-backend:local ./backend
docker build -t clinic-frontend:local ./frontend
```

The backend build runs the Maven Wrapper with Java 21 and packages the JAR. The Java 21 runtime runs as UID/GID 10001 and defaults to the Spring `production` profile. Compose starts it with a 768 MiB container limit and a JVM maximum heap percentage of 60%. The frontend build installs the lockfile with Node 22 and `npm ci`, builds `dist`, and copies it to NGINX. The NGINX master and workers run as UID/GID 101 on port 8080. The configuration and assets are readable by that account, and NGINX writes its PID and temporary files under `/tmp`. Each build context allowlists its source inputs. Run the regression suites separately from the image build.

NGINX serves direct SPA routes and refreshes through `index.html`, with revalidation. Missing assets under `/assets/` return 404 and generated fingerprinted assets are cacheable. `/api` and `/api/...` reach Spring with the original path and query. NGINX preserves application responses, including status, content type and `Cache-Control: no-store`. It replaces the forwarded protocol and client address, derives an explicit port from the browser-facing Host header, and clears client-supplied forwarded host, prefix and standard `Forwarded` headers. Spring uses the forwarded port for same-origin requests through custom host ports. Compose publishes NGINX on loopback. Spring and PostgreSQL have no published ports.

The internal `proxy` bridge contains NGINX and Spring. NGINX reserves `172.30.82.2` inside `172.30.82.0/29`. Docker assigns Spring an address from `172.30.82.4/30`, so Spring can join first without taking NGINX's address. Tomcat honors forwarded headers only from `172.30.82.2`. The edge network serves NGINX ingress and the database network serves Spring's PostgreSQL connection. Keep other services off the proxy bridge. If the subnet overlaps an existing network, update the subnet, dynamic range, NGINX address and Tomcat matcher together. Use one rehearsal stack per engine with the supplied subnet. If an earlier rehearsal created the proxy bridge, bring that project down normally to remove the old bridge and preserve its database volume.

## Configure the rehearsal

Create an ignored `.env.production-like` with the fields below. Use disposable credentials. Exported shell variables take precedence over `--env-file`. Clear stale variables or correct the env file before proceeding if the preflight reports a mismatch. The preflight evaluates Compose's resolved model and shows only the database host, port and name for each connection. Keep raw `docker compose config` output private and use `config -q` for syntax checks. [Compose interpolation precedence](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/#ways-to-set-variables-with-interpolation)

| Variable | Value or purpose |
| --- | --- |
| `CLINIC_DB_URL` | Staff JDBC URL. For the isolated profile use `jdbc:postgresql://postgres:5432/clinic_verify`. |
| `CLINIC_DB_USER` | Staff database username. The disposable workflow requires the effective value `clinic_app`, which is the default. |
| `CLINIC_DB_PASSWORD` | Password for the staff database role. |
| `CLINIC_DISPLAY_DB_URL` | Separate display JDBC setting. Use the same clinic database as the staff URL. |
| `CLINIC_DISPLAY_DB_PASSWORD` | Dedicated display password. The application fixes the display username to `display_reader`. |
| `CLINIC_JWT_SECRET_BASE64` | Base64 encoding of at least 32 cryptographically random bytes. Keep it stable across restarts. Rotation invalidates current staff tokens. |
| `LOG_LEVEL` | Optional Spring logging level. Defaults to `INFO`. |
| `CLINIC_HTTP_PORT` | Optional host loopback port for NGINX. Defaults to `8080`. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Integration profile only. Use the defaults `clinic_verify` and `postgres`, and set a disposable administrator password. |

The production profile uses the default empty CORS allowlist for the same-origin frontend. Keep credentials out of build arguments, image layers, JDBC URLs and `VITE_*` variables. Compose environment variables are visible to Docker administrators. Review running services with targeted inspection to avoid printing credentials.

For an approved external database using verified TLS, configure both JDBC URLs with `sslmode=verify-full&sslrootcert=/run/clinic-ca/root.crt`. Use the endpoint hostname from the certificate and provide the CA bundle through a read-only bind mount at that path, readable by UID 10001. Pass the local Compose override that adds this backend mount with `--tls-override`; pass the local CA bundle path to Flyway validation with `--ca-file`. Use certificate verification for provisioning clients as well. The disposable profile uses Docker-private connections without PostgreSQL TLS.

## Prepare the disposable database and start

Use a fresh project and volume. These PowerShell examples use `clinic-rehearsal`. On Windows with Docker Desktop, check the selected local Linux engine first. If you choose another project or env file, pass the same `--project` and `--env-file` to the script and adjust `$stack`. The `start-db` and `start` actions rerun preflight before calling Compose. Both staff and display must resolve to the exact disposable database. An exported `CLINIC_DB_USER` that resolves to any other role fails even when the env file names `clinic_app`. Stop if any check fails.

```powershell
$env:DOCKER_CONTEXT = 'desktop-linux' # Docker Desktop on Windows
docker info --format '{{.OSType}} {{.ServerVersion}}'
if ($LASTEXITCODE -ne 0) { throw 'Linux Docker engine is unavailable' }
$stack = @('-p', 'clinic-rehearsal', '--env-file', '.env.production-like', '-f', 'compose.production.yaml', '--profile', 'integration')
docker compose @stack config -q
if ($LASTEXITCODE -ne 0) { throw 'Invalid Compose configuration' }
node --test scripts/production-db.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'Production preflight tests failed' }
node scripts/production-db.mjs preflight
if ($LASTEXITCODE -ne 0) { throw 'Database target or identity preflight failed' }
node scripts/production-db.mjs start-db
if ($LASTEXITCODE -ne 0) { throw 'Database startup preflight failed' }
Get-Content -Raw backend/database/bootstrap.sql |
  docker compose @stack exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d clinic_verify
if ($LASTEXITCODE -ne 0) { throw 'Database bootstrap failed' }
docker compose @stack exec postgres psql -X -U postgres -d clinic_verify
```

In psql, set distinct passwords with `\password clinic_app` and `\password clinic_migrator`. Use the same staff password in the app configuration. Put `FLYWAY_URL`, `FLYWAY_USER=clinic_migrator` and `FLYWAY_PASSWORD` in a separate ignored `.env.migration` for the one-use container. Use `jdbc:postgresql://postgres:5432/clinic_verify` as the migration URL. Use literal `KEY=value` lines without quotes or interpolation. Before launching Flyway, the script checks the file's role and target. It passes the validated file values to Docker even if a `FLYWAY_*` variable is exported in the shell. Raw Flyway diagnostics stay out of the command output.

```powershell
node scripts/production-db.mjs preflight --migration-file .env.migration
if ($LASTEXITCODE -ne 0) { throw 'Flyway target or identity preflight failed' }
docker build --target build -t clinic-migration:local ./backend
if ($LASTEXITCODE -ne 0) { throw 'Migration image build failed' }
Get-Content -Raw backend/database/prepare-display-migration.sql |
  docker compose @stack exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d clinic_verify
if ($LASTEXITCODE -ne 0) { throw 'Migration role preparation failed' }
try {
  node scripts/production-db.mjs migrate
  if ($LASTEXITCODE -ne 0) { throw 'Database migration failed' }
} finally {
  Get-Content -Raw backend/database/finish-display-migration.sql |
    docker compose @stack exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d clinic_verify
  if ($LASTEXITCODE -ne 0) { throw 'Database migration role cleanup failed' }
}
```

After migration and cleanup succeed, activate `display_reader` using the [public API setup](public-queue-api.md) and set its separate password. Before creating synthetic accounts, confirm the integration target interactively. Use psql through `docker compose @stack exec postgres` on the same project, and follow the [staff provisioning procedure](staff-authentication.md) for a synthetic Front Desk user and two synthetic doctors.

```powershell
node scripts/production-db.mjs confirm-writes
if ($LASTEXITCODE -ne 0) { throw 'Synthetic provisioning was not authorized' }
docker compose @stack exec postgres psql -X -U postgres -d clinic_verify
```

Once the synthetic accounts are provisioned, start Spring and NGINX.

```powershell
node scripts/production-db.mjs start
if ($LASTEXITCODE -ne 0) { throw 'Packaged stack startup failed' }
docker compose @stack ps
```

For an approved, pre-provisioned external database, use its env file and pass `--expected-external db.example.internal:5432/clinic` with the exact authorized target to `preflight`, `start` and `validate`. Use a separate project for that stack and omit the `integration` profile from its Compose commands. The script rejects mismatched or ambiguous JDBC targets, external bootstrap/migration actions and external synthetic-write confirmation. Use existing authorized staff credentials for the release checks.

## Verify release readiness

Compose checks the Spring listening socket and the NGINX frontend shell. Run the separate checks below after startup and after replacing either service. They exercise AC01, AC05 and AC06 from the [acceptance criteria](product-requirements.md#acceptance-and-traceability).

1. Run `node scripts/production-db.mjs validate` with the same project and target options as startup. It runs `flyway:validate` against the verified staff database using the separate migration credential. A Flyway error fails the command.
2. Run the authenticated and anonymous checks through the published NGINX port. Use a private PowerShell session and enter the Front Desk credential through the masked prompt. Use the actual published port if `CLINIC_HTTP_PORT` differs from 8080.

   ```powershell
   $credential = Get-Credential -Message 'Front Desk release readiness'
   try {
     $env:CLINIC_CHECK_LOGIN = $credential.UserName
     $env:CLINIC_CHECK_PASSWORD = $credential.GetNetworkCredential().Password
     node scripts/production-http.mjs 8080
     if ($LASTEXITCODE -ne 0) { throw 'HTTP release readiness failed' }
   } finally {
     Remove-Item Env:CLINIC_CHECK_LOGIN, Env:CLINIC_CHECK_PASSWORD -ErrorAction SilentlyContinue
     Remove-Variable credential -ErrorAction SilentlyContinue
   }
   ```

The HTTP script signs in to obtain a token in memory, then requires HTTP 200 from the authenticated, read-only doctor directory. It independently requires HTTP 200 from the anonymous display, JSON with `Cache-Control: no-store`, and exactly `doctors` containing rows with `doctorId`, `doctorLabel`, `currentNumber` and at most three `upcomingNumbers`. Extra fields, including patient names, ages, mobile numbers and visit identifiers, fail readiness. Credentials, JWTs and response bodies are omitted from output. HTTP failures and unexpected responses return a nonzero exit code. HTTP 409 `QUEUE_POLICY_PENDING` reports a policy pause and leaves the release check failed. HTTP 503 `DISPLAY_UNAVAILABLE` points to the display connection or view permissions. Review the open policy with the clinic before proceeding if the display is paused.

For the separate synthetic write rehearsal, rerun `node scripts/production-db.mjs confirm-writes` and proceed only on success with the printed address. The command requires a local Docker socket or Windows named pipe so that the printed loopback address refers to this host. It checks the running backend's staff role and both database targets against the Compose configuration, verifies the local integration network, then asks you to type the project and database target. The display login remains `display_reader`. If you change the stack, re-run confirmation. Open and refresh `/front-desk`, `/doctor` and `/display`, verify role enforcement, register a synthetic visit, call it and complete it, and observe the display update. Rerun the public response check while synthetic visits exist. Use a dedicated test doctor and distinct synthetic details.

## Apply Admin migrations and provision the initial admin

Use the existing project and volume for an already initialized disposable rehearsal. Stop traffic before upgrading, apply the forward migrations, and start the updated images. The commands retain the database volume and visit history. For a new database, follow the bootstrap procedure above first.

```powershell
$env:DOCKER_CONTEXT = 'desktop-linux'
$stack = @('-p', 'clinic-rehearsal', '--env-file', '.env.production-like', '-f', 'compose.production.yaml', '--profile', 'integration')
node scripts/production-db.mjs preflight --migration-file .env.migration
if ($LASTEXITCODE) { throw 'Database preflight failed' }
docker compose @stack stop frontend
if ($LASTEXITCODE) { throw 'Could not stop NGINX' }
docker compose @stack stop backend
if ($LASTEXITCODE) { throw 'Could not stop Spring Boot' }
node scripts/production-db.mjs start-db
if ($LASTEXITCODE) { throw 'Could not start the database' }
docker build --target build -t clinic-migration:local ./backend
if ($LASTEXITCODE) { throw 'Migration image build failed' }
Get-Content -Raw backend/database/prepare-display-migration.sql |
  docker compose @stack exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d clinic_verify
if ($LASTEXITCODE) { throw 'Migration role preparation failed' }
try {
  node scripts/production-db.mjs migrate
  if ($LASTEXITCODE) { throw 'Flyway migration failed' }
} finally {
  Get-Content -Raw backend/database/finish-display-migration.sql |
    docker compose @stack exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d clinic_verify
  if ($LASTEXITCODE) { throw 'Migration role cleanup failed' }
}
node scripts/production-db.mjs start
if ($LASTEXITCODE) { throw 'Application startup failed' }
node scripts/production-db.mjs validate
if ($LASTEXITCODE) { throw 'Flyway validation failed' }
```

After migration, provision the first admin from a private PowerShell session. The same backend image runs a one-shot `--provision-initial-admin` command, which exits without starting an HTTP server. The command uses the checked migration identity. Bootstrap credentials are passed only to the one-use container, whose environment is visible to Docker administrators while it runs. A repeat with the same admin login preserves the existing password. An account conflict or missing credentials fails with a nonzero exit code.

```powershell
node scripts/production-db.mjs preflight --migration-file .env.migration
if ($LASTEXITCODE) { throw 'Database preflight failed' }
$migration = @{}
foreach ($line in Get-Content -LiteralPath '.env.migration') {
  if ($line -match '^(FLYWAY_URL|FLYWAY_USER|FLYWAY_PASSWORD)=(.+)$') {
    $migration[$Matches[1]] = $Matches[2]
  }
}
$adminLogin = Read-Host 'Initial admin username'
$securePassword = Read-Host 'Initial admin password' -AsSecureString
try {
  $env:ADMIN_USERNAME = $adminLogin
  $env:ADMIN_PASSWORD = [pscredential]::new($adminLogin, $securePassword).GetNetworkCredential().Password
  $env:FLYWAY_URL = $migration.FLYWAY_URL
  $env:FLYWAY_USER = $migration.FLYWAY_USER
  $env:FLYWAY_PASSWORD = $migration.FLYWAY_PASSWORD
  docker compose @stack run --rm --no-deps `
    -e ADMIN_USERNAME -e ADMIN_PASSWORD -e FLYWAY_URL -e FLYWAY_USER -e FLYWAY_PASSWORD `
    backend --provision-initial-admin
  if ($LASTEXITCODE) { throw 'Initial admin provisioning failed' }
} finally {
  Remove-Item Env:ADMIN_USERNAME, Env:ADMIN_PASSWORD, Env:FLYWAY_URL, Env:FLYWAY_USER, Env:FLYWAY_PASSWORD -ErrorAction SilentlyContinue
  Remove-Variable migration, securePassword, adminLogin -ErrorAction SilentlyContinue
}
```

Open `/admin/login` on the published NGINX port and sign in. The [Admin API](admin-api.md) specifies authorization, deactivation, and history behavior.

## Verify proxy allocation and replacement

On the running disposable stack, inspect the proxy bridge and verify the API through the published NGINX port before and after replacing Spring. NGINX should own `172.30.82.2/29`. Spring's address should be inside the dynamic range and may change when its container is replaced.

```powershell
$proxy = 'clinic-rehearsal_proxy'
docker network inspect $proxy --format '{{range .Containers}}{{println .Name .IPv4Address}}{{end}}'
$binding = docker compose @stack port frontend 8080
if ($binding -notmatch '^127\.0\.0\.1:\d+$') { throw 'Unexpected NGINX port binding' }
curl.exe --fail --silent --show-error "http://$binding/api/health"
if ($LASTEXITCODE -ne 0) { throw 'NGINX proxy check failed' }

node scripts/production-db.mjs preflight
if ($LASTEXITCODE -ne 0) { throw 'Database target or identity preflight failed' }
docker compose @stack up -d --no-deps --force-recreate --wait backend
if ($LASTEXITCODE -ne 0) { throw 'Backend replacement failed' }

docker network inspect $proxy --format '{{range .Containers}}{{println .Name .IPv4Address}}{{end}}'
curl.exe --fail --silent --show-error --retry 8 --retry-delay 1 "http://$binding/api/health"
if ($LASTEXITCODE -ne 0) { throw 'NGINX could not reach the replacement backend' }
```

If you use a different project name, adjust `$proxy` and pass `--project` to the preflight. Run release readiness again after the replacement check.

## Logs, restart, configuration and shutdown

```powershell
docker compose @stack logs --tail 100 frontend backend
docker compose @stack ps
docker compose @stack exec frontend nginx -t
docker compose @stack port backend 8080
docker compose @stack --profile integration port postgres 5432
docker compose @stack restart backend
node scripts/production-db.mjs start
```

The port queries should report no published backend or PostgreSQL port. Run release readiness after restart. NGINX resolves the backend through Docker DNS so it can pick up a replacement. Use the checked `start` command to apply changed environment values or rebuild bundled configuration. A restart retains the existing environment.

Stop NGINX first so it quits accepting requests and drains workers with SIGQUIT. NGINX allows 25 seconds for worker shutdown and Compose allows 30 seconds before a forced stop. Once NGINX stops, Spring receives SIGTERM. It allows 25 seconds per shutdown phase with a 35-second Compose grace period. Keep PostgreSQL running until Spring exits. [NGINX shutdown signals](https://nginx.org/en/docs/control.html) · [Spring Boot graceful shutdown](https://docs.spring.io/spring-boot/reference/web/graceful-shutdown.html)

```powershell
docker compose @stack stop frontend
if ($LASTEXITCODE -ne 0) { throw 'NGINX shutdown failed' }
docker compose @stack stop backend
if ($LASTEXITCODE -ne 0) { throw 'Spring shutdown failed' }
docker compose @stack ps --all
$stopped = docker compose @stack ps --all --quiet frontend backend
docker inspect --format '{{.Name}} {{.State.ExitCode}} {{.State.FinishedAt}}' $stopped
docker compose @stack down
```

During a Docker rehearsal, issue a controlled slow read through NGINX and start the stop sequence while the request is in flight. Verify the request completes within the timeout, NGINX stops before Spring, Spring logs graceful completion, neither container exits with code 137, and PostgreSQL is still up before `down`. Shutdown preserves the integration volume. For a dedicated disposable project, `down --volumes` also removes its database data.

## Before AWS deployment

The stack uses local HTTP. Production still needs HTTPS and certificate renewal, domain routing, private RDS provisioning with verified TLS, cloud secret delivery, monitoring, backups and a restore rehearsal, and a CI/CD release and rollback path. Validate the selected RDS minor version and instance class. PostgreSQL 17 remains a separate compatibility check. Docker restart policies retry exited containers. An unhealthy process that remains running requires operational response. The end-of-day Q2 decision remains open.
