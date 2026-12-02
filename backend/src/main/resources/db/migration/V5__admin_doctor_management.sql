ALTER TABLE clinic_private.doctor
  ADD COLUMN active boolean NOT NULL DEFAULT true,
  ADD COLUMN token_version bigint NOT NULL DEFAULT 0 CHECK (token_version >= 0);

CREATE INDEX visit_doctor_history
  ON clinic_private.visit (doctor_id, clinic_date DESC, id DESC);

CREATE FUNCTION clinic_private.create_doctor_account(label text, staff_login text, bcrypt_hash text)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  new_doctor_id bigint;
BEGIN
  INSERT INTO clinic_private.doctor (display_label) VALUES (label) RETURNING id INTO new_doctor_id;
  INSERT INTO clinic_private.staff_account (login, password_hash, role, doctor_id)
    VALUES (staff_login, bcrypt_hash, 'DOCTOR', new_doctor_id);
  RETURN new_doctor_id;
END;
$$;

REVOKE ALL ON FUNCTION clinic_private.create_doctor_account(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION clinic_private.create_doctor_account(text, text, text) TO clinic_app;
GRANT UPDATE (active, token_version) ON clinic_private.doctor TO clinic_app;
GRANT SELECT (active) ON clinic_private.doctor TO display_view_owner;
GRANT CREATE ON SCHEMA display TO display_view_owner;

SET LOCAL ROLE display_view_owner;

CREATE OR REPLACE VIEW display.queue_board
WITH (security_barrier = true, security_invoker = false) AS
WITH clinic_day AS (
  SELECT (pg_catalog.statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date AS business_date
),
policy AS MATERIALIZED (
  SELECT EXISTS (
    SELECT 1 FROM clinic_private.visit
    WHERE clinic_date < day.business_date AND state IN ('WAITING', 'CALLED')
  ) AS pending FROM clinic_day AS day
)
SELECT
  doctor.id AS doctor_id,
  doctor.display_label AS doctor_label,
  CASE WHEN policy.pending THEN NULL::integer ELSE (
    SELECT called.queue_number
    FROM clinic_private.visit AS called
    WHERE called.doctor_id = doctor.id
      AND called.clinic_date = day.business_date
      AND called.state = 'CALLED'
  ) END AS current_number,
  CASE WHEN policy.pending THEN NULL::integer[] ELSE ARRAY(
    SELECT waiting.queue_number
    FROM clinic_private.visit AS waiting
    WHERE waiting.doctor_id = doctor.id
      AND waiting.clinic_date = day.business_date
      AND waiting.state = 'WAITING'
    ORDER BY waiting.queue_number
    LIMIT 3
  ) END AS upcoming_numbers
FROM clinic_private.doctor AS doctor
CROSS JOIN clinic_day AS day
CROSS JOIN policy
WHERE doctor.active;

RESET ROLE;
REVOKE CREATE ON SCHEMA display FROM display_view_owner;
