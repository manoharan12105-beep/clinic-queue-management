CREATE SCHEMA clinic_private;

CREATE TABLE clinic_private.doctor (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  display_label text NOT NULL CHECK (display_label ~ '[^[:space:]]')
);

CREATE TABLE clinic_private.staff_account (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login text NOT NULL UNIQUE CHECK (login ~ '[^[:space:]]'),
  password_hash text NOT NULL CHECK (password_hash ~ '[^[:space:]]'),
  role text NOT NULL CHECK (role IN ('FRONT_DESK', 'DOCTOR')),
  doctor_id bigint UNIQUE REFERENCES clinic_private.doctor (id) ON DELETE RESTRICT,
  CHECK ((role = 'DOCTOR') = (doctor_id IS NOT NULL))
);

CREATE TABLE clinic_private.queue_day (
  doctor_id bigint NOT NULL REFERENCES clinic_private.doctor (id) ON DELETE RESTRICT,
  clinic_date date NOT NULL,
  last_number integer NOT NULL CHECK (last_number > 0),
  PRIMARY KEY (doctor_id, clinic_date)
);

CREATE TABLE clinic_private.visit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  doctor_id bigint NOT NULL,
  clinic_date date NOT NULL,
  queue_number integer NOT NULL CHECK (queue_number > 0),
  state text NOT NULL,
  registered_at timestamptz NOT NULL,
  called_at timestamptz,
  done_at timestamptz,
  FOREIGN KEY (doctor_id, clinic_date)
    REFERENCES clinic_private.queue_day (doctor_id, clinic_date) ON DELETE RESTRICT,
  UNIQUE (doctor_id, clinic_date, queue_number),
  CHECK (
    (state = 'WAITING' AND called_at IS NULL AND done_at IS NULL)
    OR (state = 'CALLED' AND called_at IS NOT NULL AND done_at IS NULL)
    OR (state = 'DONE' AND called_at IS NOT NULL AND done_at IS NOT NULL)
  ),
  CHECK (registered_at <= called_at AND called_at <= done_at)
);

CREATE TABLE clinic_private.visit_details (
  visit_id bigint PRIMARY KEY REFERENCES clinic_private.visit (id) ON DELETE RESTRICT,
  patient_name text NOT NULL CHECK (patient_name ~ '[^[:space:]]'),
  age integer NOT NULL CHECK (age >= 0),
  mobile text NOT NULL CHECK (mobile ~ '[^[:space:]]')
);

-- One called visit per doctor across all clinic dates, independent of end-of-day policy.
CREATE UNIQUE INDEX visit_one_called_per_doctor
  ON clinic_private.visit (doctor_id) WHERE state = 'CALLED';
CREATE INDEX visit_waiting_by_doctor_day
  ON clinic_private.visit (doctor_id, clinic_date, queue_number) WHERE state = 'WAITING';
CREATE INDEX visit_activity_by_day
  ON clinic_private.visit (clinic_date, registered_at, id);

CREATE FUNCTION clinic_private.enforce_visit_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state IS DISTINCT FROM 'WAITING' THEN
      RAISE EXCEPTION 'New visits must start in WAITING' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF ROW(NEW.id, NEW.doctor_id, NEW.clinic_date, NEW.queue_number, NEW.registered_at)
      IS DISTINCT FROM
      ROW(OLD.id, OLD.doctor_id, OLD.clinic_date, OLD.queue_number, OLD.registered_at) THEN
    RAISE EXCEPTION 'Visit registration fields are immutable' USING ERRCODE = '23514';
  END IF;

  IF OLD.state = 'WAITING' AND NEW.state = 'CALLED' THEN
    RETURN NEW;
  END IF;
  IF OLD.state = 'CALLED' AND NEW.state = 'DONE'
      AND NEW.called_at IS NOT DISTINCT FROM OLD.called_at THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid visit transition' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER enforce_visit_lifecycle
  BEFORE INSERT OR UPDATE ON clinic_private.visit
  FOR EACH ROW EXECUTE FUNCTION clinic_private.enforce_visit_lifecycle();
