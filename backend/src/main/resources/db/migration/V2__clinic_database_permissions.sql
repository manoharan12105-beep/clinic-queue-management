CREATE SCHEMA display;

REVOKE ALL ON SCHEMA clinic_private, display, clinic_migrations FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA clinic_private, clinic_migrations FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA clinic_private FROM PUBLIC;
REVOKE ALL ON FUNCTION clinic_private.enforce_visit_lifecycle() FROM PUBLIC;

GRANT USAGE ON SCHEMA clinic_private TO clinic_app, display_view_owner;
GRANT USAGE ON SCHEMA display TO display_view_owner;

GRANT SELECT ON clinic_private.doctor, clinic_private.staff_account,
  clinic_private.queue_day, clinic_private.visit, clinic_private.visit_details TO clinic_app;
-- PostgreSQL row locks require UPDATE on at least one column.
GRANT UPDATE (display_label) ON clinic_private.doctor TO clinic_app;
GRANT INSERT ON clinic_private.queue_day, clinic_private.visit, clinic_private.visit_details TO clinic_app;
GRANT UPDATE (last_number) ON clinic_private.queue_day TO clinic_app;
GRANT UPDATE (state, called_at, done_at) ON clinic_private.visit TO clinic_app;
GRANT USAGE ON SEQUENCE clinic_private.visit_id_seq TO clinic_app;

GRANT SELECT (id, display_label) ON clinic_private.doctor TO display_view_owner;
GRANT SELECT (doctor_id, clinic_date, queue_number, state)
  ON clinic_private.visit TO display_view_owner;
