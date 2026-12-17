-- Unallocated callback worker privilege seam, following the existing dedicated
-- communications worker pattern. No login credential is created or embedded.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_realtime_worker') THEN
    CREATE ROLE becomuna_realtime_worker NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_realtime_worker'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app','becomuna_realtime_worker','MEMBER')
    OR pg_has_role('becomuna_realtime_worker','becomuna_app','MEMBER')
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime'
      AND pg_has_role(r.oid,'becomuna_realtime_worker','MEMBER')) THEN
    RAISE EXCEPTION 'unsafe native media receipt worker role';
  END IF;
END $$;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_realtime_worker;
REVOKE ALL ON TABLE public.native_meeting_room_instances,public.native_meeting_connections,public.native_media_observations FROM becomuna_realtime_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_native_media_observation(
 uuid,uuid,text,text,timestamptz,text,text,text,text,text,text
) TO becomuna_realtime_worker;
