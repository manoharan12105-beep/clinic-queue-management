# Database setup and migrations

Use a dedicated clinic database on PostgreSQL 17. For a Phase 2 Compose volume, first check the database's existing schemas, objects and role names. Phase 2 did not create the application tables. Investigate unexpected objects before applying the initial migrations and preserve the existing volume.

## Provision the roles

From the repository root, run the one-time bootstrap against the local Compose database. It creates cluster roles, so use a cluster where these role names are available. The provisioning administrator must be able to create roles, assign schema ownership and change database privileges.

```powershell
Get-Content backend/database/bootstrap.sql |
  docker compose exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker compose exec postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

At the interactive psql prompt, run `\password clinic_migrator` and `\password clinic_app`. Use distinct passwords. The application password must match `CLINIC_DB_PASSWORD` in the local `.env`. Supply the migration password only to the migration command through your secret store or a temporary process environment variable. The backend process uses the application login.

Bootstrap removes the database's default PUBLIC privileges, including CONNECT and TEMPORARY, and removes PUBLIC access to the shared `public` schema. The new roles have no memberships and runtime access is granted explicitly. The migration role owns the migration history and the schemas it creates. Its defaults remove PUBLIC access to newly created functions and types. PostgreSQL's default grants for new tables and sequences give PUBLIC no access. Audit explicit grants, role memberships, ownership and default ACLs whenever provisioning or schema ownership changes.

The staff role can read the private workflow tables, create registrations, advance counters and update lifecycle columns. PostgreSQL requires UPDATE on at least one doctor column to lock the doctor row, so V2 grants UPDATE on `display_label` for this purpose. Administer doctor and staff account creation with a privileged provisioning process. The view owner has operational column reads only. The reserved display reader has no login or access until the clinic approves the cross-midnight policy.

## Apply and inspect migrations

In a separate PowerShell session, set `FLYWAY_URL`, `FLYWAY_USER=clinic_migrator` and `FLYWAY_PASSWORD` in the process environment. Use the same database and port that the backend will connect to. From the repository root:

```powershell
Set-Location backend
$env:MAVEN_OPTS = "$env:MAVEN_OPTS -Duser.timezone=UTC"
.\mvnw.cmd flyway:migrate
.\mvnw.cmd flyway:validate
.\mvnw.cmd flyway:info
Remove-Item Env:FLYWAY_PASSWORD
```

On macOS or Linux, use `export MAVEN_OPTS="$MAVEN_OPTS -Duser.timezone=UTC"`, run `sh ./mvnw` and clear the password with `unset FLYWAY_PASSWORD`. UTC prevents the JDBC driver from sending a workstation-specific timezone alias and leaves clinic date calculation in `Asia/Kolkata`. Flyway records V1 and V2 in `clinic_migrations.flyway_schema_history`. Hibernate and Spring SQL initialization remain disabled. Flyway runs independently of Spring startup. Apply changes first to a disposable PostgreSQL 17 database, then use new migrations for changes to any installed version.

## Verify the database foundation

Use a fresh disposable container for each run. The test script writes synthetic fixtures and checks real PostgreSQL locks and privileges. The container's loopback-only trust authentication is for this isolated test.

```powershell
docker run --rm -d --name clinic-phase3-test -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=clinic_verify -p 127.0.0.1::5432 postgres:17
docker exec clinic-phase3-test pg_isready -h 127.0.0.1 -U postgres -d clinic_verify
Get-Content backend/database/bootstrap.sql | docker exec -i clinic-phase3-test psql -X -U postgres -d clinic_verify
$clinicTestPort = (docker port clinic-phase3-test 5432/tcp).Split(':')[-1]
$env:FLYWAY_URL = "jdbc:postgresql://127.0.0.1:$clinicTestPort/clinic_verify"
$env:FLYWAY_USER = 'clinic_migrator'
$env:MAVEN_OPTS = "$env:MAVEN_OPTS -Duser.timezone=UTC"
Push-Location backend
.\mvnw.cmd -B flyway:migrate flyway:validate flyway:migrate flyway:info verify
Pop-Location
Get-Content backend/database/verify.sh | docker exec -i clinic-phase3-test sh -c "tr -d '\r' | sh"
docker stop clinic-phase3-test
```

Wait for readiness before bootstrapping. The verification covers both counter races, registration rollback, the clinic midnight boundary, doctor-scoped SQL, lifecycle history, and the effective grants of the prepared database roles. Public board projection and reader-to-view access can be exercised after Q2 is resolved. Authentication-to-doctor ownership is verified with the future staff workflows.
