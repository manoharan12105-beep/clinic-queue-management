\set ON_ERROR_STOP on

-- Run as a provisioning administrator after the migration attempt, including on failure.
REVOKE display_view_owner FROM clinic_migrator;

DO $$
BEGIN
  IF pg_has_role('clinic_migrator', 'display_view_owner', 'MEMBER') THEN
    RAISE EXCEPTION 'Migration role still has membership in the view owner role';
  END IF;

  IF has_schema_privilege('display_view_owner', pg_catalog.to_regnamespace('display'), 'CREATE') THEN
    RAISE EXCEPTION 'View owner still has effective CREATE privilege on display';
  END IF;
END;
$$;
