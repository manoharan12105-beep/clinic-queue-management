GRANT CREATE ON SCHEMA display TO display_view_owner;
GRANT USAGE ON SCHEMA display TO display_reader;

SET LOCAL ROLE display_view_owner;

CREATE VIEW display.queue_board
WITH (security_barrier = true, security_invoker = false) AS
WITH clinic_day AS (
  SELECT (pg_catalog.statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date AS business_date
),
policy AS MATERIALIZED (
  SELECT EXISTS (
    SELECT 1
    FROM clinic_private.doctor AS guarded_doctor
    WHERE EXISTS (
      SELECT 1
      FROM clinic_private.visit AS waiting
      WHERE waiting.doctor_id = guarded_doctor.id
        AND waiting.clinic_date < day.business_date
        AND waiting.state = 'WAITING'
    ) OR EXISTS (
      SELECT 1
      FROM clinic_private.visit AS called
      WHERE called.doctor_id = guarded_doctor.id
        AND called.clinic_date < day.business_date
        AND called.state = 'CALLED'
    )
  ) AS pending
  FROM clinic_day AS day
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
CROSS JOIN policy;

REVOKE ALL ON display.queue_board FROM PUBLIC;
GRANT SELECT ON display.queue_board TO display_reader;

RESET ROLE;

REVOKE CREATE ON SCHEMA display FROM display_view_owner;
