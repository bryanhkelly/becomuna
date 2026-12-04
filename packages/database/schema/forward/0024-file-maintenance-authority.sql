-- Dedicated non-login capability; deployment provisions the worker login.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_file_maintenance') THEN
    CREATE ROLE becomuna_file_maintenance NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_file_maintenance'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app','becomuna_file_maintenance','MEMBER')
    OR pg_has_role('becomuna_file_maintenance','becomuna_app','MEMBER')
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime'
      AND pg_has_role(r.oid,'becomuna_file_maintenance','MEMBER')) THEN
    RAISE EXCEPTION 'unsafe file maintenance role';
  END IF;
END $$;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_file_maintenance;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_abandoned_file_uploads(uuid,integer) TO becomuna_file_maintenance;
GRANT EXECUTE ON FUNCTION becomuna_auth.confirm_abandoned_file_cleanup(uuid,uuid) TO becomuna_file_maintenance;
