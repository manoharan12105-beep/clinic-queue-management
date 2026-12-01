\set ON_ERROR_STOP on

-- Run once in the dedicated clinic database as a provisioning administrator.
BEGIN;

CREATE ROLE clinic_migrator LOGIN NOINHERIT;
CREATE ROLE clinic_app LOGIN NOINHERIT;
CREATE ROLE display_view_owner NOLOGIN NOINHERIT;
CREATE ROLE display_reader NOLOGIN NOINHERIT;

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO clinic_migrator, clinic_app', current_database()) \gexec
SELECT format('GRANT CREATE ON DATABASE %I TO clinic_migrator', current_database()) \gexec

REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA clinic_migrations AUTHORIZATION clinic_migrator;

ALTER ROLE clinic_migrator SET search_path = pg_catalog;
ALTER ROLE clinic_app SET search_path = pg_catalog;
ALTER ROLE display_view_owner SET search_path = pg_catalog;
ALTER ROLE display_reader SET search_path = pg_catalog;

ALTER DEFAULT PRIVILEGES FOR ROLE clinic_migrator
  REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE clinic_migrator
  REVOKE ALL ON TYPES FROM PUBLIC;

COMMIT;
