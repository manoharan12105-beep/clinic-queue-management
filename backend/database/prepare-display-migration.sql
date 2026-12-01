\set ON_ERROR_STOP on

-- Run as a provisioning administrator immediately before applying V3.
GRANT display_view_owner TO clinic_migrator WITH INHERIT FALSE, SET TRUE;
