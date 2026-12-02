ALTER TABLE clinic_private.staff_account
  DROP CONSTRAINT staff_account_role_check,
  ADD CONSTRAINT staff_account_role_check CHECK (role IN ('FRONT_DESK', 'DOCTOR', 'ADMIN'));
