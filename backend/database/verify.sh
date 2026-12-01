#!/bin/sh
# Run inside a disposable PostgreSQL test container after both migrations.
set -eu
test "${POSTGRES_DB:?}" = clinic_verify

admin() {
  psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U postgres -d "$POSTGRES_DB" "$@"
}
app() {
  psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U clinic_app -d "$POSTGRES_DB" "$@"
}
equal() {
  if [ "$1" != "$2" ]; then
    printf 'Expected <%s>, got <%s>\n' "$2" "$1" >&2
    exit 1
  fi
}
reject() {
  expected=$1
  shift
  if result=$("$@" 2>&1); then
    echo "Expected PostgreSQL error $expected" >&2
    exit 1
  fi
  case "$result" in
    *"ERROR:  $expected:"*) ;;
    *) echo "$result" >&2; exit 1 ;;
  esac
}

equal "$(admin -c 'SHOW server_version_num' | cut -c1-2)" 17
equal "$(admin -c "SELECT count(*) FROM clinic_migrations.flyway_schema_history WHERE success AND version IN ('1','2')")" 2
equal "$(admin -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'clinic_private' AND tableowner = 'clinic_migrator'")" 5
equal "$(app -c 'SELECT current_user')" clinic_app
admin <<'SQL'
INSERT INTO clinic_private.doctor (display_label) VALUES ('Synthetic A'), ('Synthetic B');
INSERT INTO clinic_private.staff_account (login,password_hash,role,doctor_id)
VALUES ('test-a','fixture','DOCTOR',1), ('test-b','fixture','DOCTOR',2);
SQL

allocate() {
  app -v doctor="$1" -v instant="$2" -v pause="$3" -v age="$4" <<'SQL'
SET TIME ZONE 'Pacific/Honolulu';
BEGIN;
SELECT (:'instant'::timestamptz AT TIME ZONE 'Asia/Kolkata')::date AS clinic_date \gset
INSERT INTO clinic_private.queue_day AS q VALUES (:doctor, :'clinic_date', 1)
ON CONFLICT (doctor_id,clinic_date) DO UPDATE SET last_number=q.last_number+1
RETURNING last_number AS queue_number \gset
INSERT INTO clinic_private.visit (doctor_id,clinic_date,queue_number,state,registered_at)
VALUES (:doctor, :'clinic_date', :queue_number, 'WAITING', :'instant')
RETURNING id \gset
INSERT INTO clinic_private.visit_details VALUES (:id,'Synthetic patient',:age,'+000000000');
SELECT pg_sleep(:pause) \g /dev/null
COMMIT;
SELECT :queue_number;
SQL
}

temp=$(mktemp -d)
trap 'rm -f "$temp/first" "$temp/second"; rmdir "$temp"' EXIT
await_session() {
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    [ "$(admin -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='$1' AND $2")" = 1 ] && return 0
    sleep 0.2
  done
  echo "Expected session $1 to satisfy $2" >&2
  return 1
}
concurrent_pair() {
  PGAPPNAME=clinic-first allocate 1 2026-12-01T18:29:59Z 4 20 >"$temp/first" &
  first=$!
  await_session clinic-first "wait_event='PgSleep'"
  PGAPPNAME=clinic-second allocate 1 2026-12-01T18:29:59Z 0 20 >"$temp/second" &
  second=$!
  await_session clinic-second "wait_event_type='Lock'"
  wait "$first"
  wait "$second"
  equal "$(cat "$temp/first")" "$1"
  equal "$(cat "$temp/second")" "$2"
}
concurrent_pair 1 2
concurrent_pair 3 4
equal "$(allocate 2 2026-12-01T18:29:59Z 0 20)" 1
reject 23514 allocate 1 2026-12-01T18:30:00Z 0 -1
equal "$(allocate 1 2026-12-01T18:30:00Z 0 20)" 1
equal "$(app -c "SELECT string_agg(queue_number::text,',' ORDER BY queue_number) FROM clinic_private.visit WHERE doctor_id=1 AND clinic_date='2026-12-01'")" 1,2,3,4
equal "$(app -c 'SELECT count(*) FROM clinic_private.visit_details')" 6
equal "$(app -c "SELECT clinic_date FROM clinic_private.visit WHERE registered_at='2026-12-01 18:30:00+00'")" 2026-12-02
echo 'PASS concurrent first and existing allocations, rollback, doctor queues and clinic midnight'

reject 23503 app -c "INSERT INTO clinic_private.queue_day VALUES (999,'2026-12-01',1)"
reject 23503 app -c "INSERT INTO clinic_private.visit (doctor_id,clinic_date,queue_number,state,registered_at) VALUES (2,'2026-12-02',1,'WAITING',now())"
reject 23503 app -c "INSERT INTO clinic_private.visit_details VALUES (999,'Synthetic patient',20,'+000')"
reject 23505 app -c 'INSERT INTO clinic_private.visit_details SELECT * FROM clinic_private.visit_details LIMIT 1'
reject 23505 app -c 'INSERT INTO clinic_private.visit (doctor_id,clinic_date,queue_number,state,registered_at) SELECT doctor_id,clinic_date,queue_number,state,registered_at FROM clinic_private.visit LIMIT 1'
reject 23505 admin -c "INSERT INTO clinic_private.staff_account (login,password_hash,role) VALUES ('test-a','fixture','FRONT_DESK')"
reject 23505 admin -c "INSERT INTO clinic_private.staff_account (login,password_hash,role,doctor_id) VALUES ('test-c','fixture','DOCTOR',1)"
echo 'PASS foreign keys and unique constraints'

call_next() {
  app -v pause="$1" <<'SQL'
BEGIN;
SELECT id FROM clinic_private.doctor WHERE id=1 FOR NO KEY UPDATE \g /dev/null
UPDATE clinic_private.visit SET state='CALLED',called_at='2026-12-01T18:30:01Z'
WHERE id = (
  SELECT id FROM clinic_private.visit
  WHERE doctor_id=1 AND clinic_date='2026-12-01' AND state='WAITING'
  ORDER BY queue_number LIMIT 1
) AND NOT EXISTS (
  SELECT 1 FROM clinic_private.visit WHERE doctor_id=1 AND state='CALLED'
)
RETURNING queue_number;
SELECT pg_sleep(:pause) \g /dev/null
COMMIT;
SQL
}
PGAPPNAME=clinic-first call_next 4 >"$temp/first" &
first=$!
await_session clinic-first "wait_event='PgSleep'"
PGAPPNAME=clinic-second call_next 0 >"$temp/second" &
second=$!
await_session clinic-second "wait_event_type='Lock'"
wait "$first"
wait "$second"
equal "$(cat "$temp/first")" 1
equal "$(cat "$temp/second")" ''
reject 23505 app -c "UPDATE clinic_private.visit SET state='CALLED',called_at=registered_at WHERE doctor_id=1 AND clinic_date='2026-12-02'"
reject 23514 app -c "UPDATE clinic_private.visit SET state='WAITING',called_at=NULL WHERE state='CALLED'"
reject 23514 app -c "UPDATE clinic_private.visit SET state='DONE',called_at=done_at,done_at=now() WHERE doctor_id=1 AND state='WAITING'"
reject 23514 app -c "UPDATE clinic_private.visit SET state='DONE',called_at=called_at+interval '1 second',done_at=called_at+interval '2 seconds' WHERE state='CALLED'"
equal "$(app -c "WITH updated AS (UPDATE clinic_private.visit SET state='DONE',done_at=now() WHERE doctor_id=2 AND id=(SELECT id FROM clinic_private.visit WHERE state='CALLED') AND state='CALLED' RETURNING id) SELECT count(*) FROM updated")" 0
equal "$(app -c "SELECT count(*) FROM clinic_private.visit WHERE doctor_id=2 AND state='WAITING'")" 1
app -c "UPDATE clinic_private.visit SET state='DONE',done_at='2026-12-01T18:30:02Z' WHERE doctor_id=1 AND state='CALLED'"
equal "$(app -c "SELECT count(*) FROM clinic_private.visit WHERE doctor_id=1 AND state='DONE' AND registered_at='2026-12-01T18:29:59Z' AND called_at='2026-12-01T18:30:01Z' AND done_at='2026-12-01T18:30:02Z'")" 1
equal "$(app -c "WITH updated AS (UPDATE clinic_private.visit SET state='DONE',done_at=now() WHERE doctor_id=1 AND state='CALLED' AND id=(SELECT id FROM clinic_private.visit WHERE state='DONE') RETURNING id) SELECT count(*) FROM updated")" 0
echo 'PASS concurrent calls, lifecycle, timestamp preservation and doctor-scoped updates'

reject 42501 app -c 'SET ROLE clinic_migrator'
reject 42501 app -c 'CREATE TEMP TABLE denied (id integer)'
reject 42501 app -c 'DELETE FROM clinic_private.visit'
reject 42501 app -c 'SELECT * FROM clinic_migrations.flyway_schema_history'
equal "$(admin -c "SET ROLE display_view_owner; SELECT count(doctor_id) FROM clinic_private.visit")" 6
reject 42501 admin -c 'SET ROLE display_view_owner; SELECT * FROM clinic_private.visit_details'
reject 42501 admin -c 'SET ROLE display_view_owner; SELECT password_hash FROM clinic_private.staff_account'
reject 42501 admin -c 'SET ROLE display_view_owner; SELECT registered_at FROM clinic_private.visit'
reject 42501 admin -c 'SET ROLE display_view_owner; CREATE TABLE display.denied (id integer)'
equal "$(admin -c "SELECT has_function_privilege('display_view_owner','clinic_private.enforce_visit_lifecycle()','EXECUTE')")" f
equal "$(admin -c "BEGIN; SET ROLE clinic_migrator; CREATE FUNCTION clinic_private.default_acl_probe() RETURNS integer LANGUAGE sql AS 'SELECT 1'; SELECT has_function_privilege('display_view_owner','clinic_private.default_acl_probe()','EXECUTE'); ROLLBACK")" f
equal "$(admin -c "SELECT rolcanlogin, has_database_privilege(rolname,current_database(),'CONNECT'), has_schema_privilege(rolname,'display','USAGE') FROM pg_roles WHERE rolname='display_reader'")" 'f|f|f'
equal "$(admin -c "SELECT count(*) FROM pg_auth_members WHERE member IN ('clinic_app'::regrole,'display_view_owner'::regrole,'display_reader'::regrole)")" 0
equal "$(admin -c "SELECT to_regclass('display.queue_board') IS NULL")" t
echo 'PASS effective role privileges and reserved display access'
