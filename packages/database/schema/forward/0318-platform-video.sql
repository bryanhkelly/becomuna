-- 0318-platform-video: one LiveKit project for the whole platform.
--
-- 1. Each organization still turns online video on for itself and keeps its
--    own account record, rooms, usage cap and history. What changes is the work
--    LiveKit itself asks for: recording a signed event, closing rooms, removing
--    people and following recordings. It was done for the one account named in
--    the server's settings and is now done for every organization's rooms, and
--    an event belongs to the organization whose stored room it names.
-- 2. The API does that work itself, so no second database login is needed. Its
--    login takes the role becomuna_api_media for that work only, the way it
--    takes becomuna_app for a request and becomuna_api_email to send email. The
--    role may call these five functions and holds no table. becomuna_app cannot
--    take it, so request handling gains nothing. 0132 forbids the API login the
--    role becomuna_realtime_worker; that rule stands, and that role, which no
--    login ever held in production, loses its functions here.
-- Replaces five functions. Adds no table and changes no stored row.

DROP FUNCTION becomuna_auth.record_native_media_observation(uuid,uuid,text,text,timestamptz,text,text,text,text,text,text),
  becomuna_auth.claim_native_media_enforcements(uuid,integer),
  becomuna_auth.complete_native_media_enforcement(uuid,uuid),
  becomuna_auth.claim_native_meeting_recordings(uuid,integer),
  becomuna_auth.complete_native_meeting_recording(uuid,uuid,text,timestamptz,timestamptz,bigint,bigint,text);

CREATE FUNCTION becomuna_auth.record_native_media_observation(
  p_event_id text,p_event_kind text,
  p_occurred_at timestamptz,p_room_name text,p_room_sid text,
  p_participant_identity text,p_participant_sid text,p_payload_digest text,p_signal_hash text
) RETURNS TABLE(receipt_id uuid,replayed boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_room uuid;
  v_connection uuid;
  v_account uuid;
  v_receipt public.native_media_observations%ROWTYPE;
  v_id uuid := gen_random_uuid();
BEGIN
  -- One signed LiveKit project serves every organization. The room name was
  -- made here and is unique, so the stored room alone says whose event this is,
  -- also for a closed room or a revoked account. No authorization is extended.
  SELECT mr.id,mr.provider_connection_id INTO STRICT v_room,v_account
    FROM public.native_meeting_room_instances mr WHERE mr.provider_room_name=p_room_name;
  IF p_event_kind IN ('participant_joined','participant_left','participant_connection_aborted') THEN
    SELECT mc.id INTO STRICT v_connection FROM public.native_meeting_connections mc
     WHERE mc.room_instance_id=v_room AND mc.provider_identity=p_participant_identity;
  ELSIF p_event_kind NOT IN ('room_started','room_finished') OR p_event_kind IS NULL
    OR p_participant_identity IS NOT NULL OR p_participant_sid IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid native media observation' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.native_media_observations(
    id,room_instance_id,provider_connection_id,connection_id,provider_event_id,
    event_kind,provider_room_sid,provider_participant_sid,occurred_at,payload_digest,signal_hash
  ) VALUES (
    v_id,v_room,v_account,v_connection,p_event_id,
    p_event_kind,p_room_sid,p_participant_sid,p_occurred_at,p_payload_digest,p_signal_hash
  ) ON CONFLICT (provider_connection_id,provider_event_id) DO NOTHING
  RETURNING * INTO v_receipt;
  IF FOUND THEN
    RETURN QUERY SELECT v_receipt.id,false;
    RETURN;
  END IF;
  SELECT * INTO STRICT v_receipt FROM public.native_media_observations mo
   WHERE mo.provider_connection_id=v_account AND mo.provider_event_id=p_event_id;
  IF v_receipt.room_instance_id IS DISTINCT FROM v_room
    OR v_receipt.connection_id IS DISTINCT FROM v_connection
    OR v_receipt.event_kind IS DISTINCT FROM p_event_kind
    OR v_receipt.provider_room_sid IS DISTINCT FROM p_room_sid
    OR v_receipt.provider_participant_sid IS DISTINCT FROM p_participant_sid
    OR v_receipt.occurred_at IS DISTINCT FROM p_occurred_at
    OR v_receipt.signal_hash IS DISTINCT FROM p_signal_hash THEN
    RAISE EXCEPTION 'Native media event replay conflict' USING ERRCODE='23505';
  END IF;
  -- A re-delivery can have a new exact-body digest (transport metadata).
  -- Keep the first receipt immutable; normalized correlation must match.
  RETURN QUERY SELECT v_receipt.id,true;
END $$;

CREATE FUNCTION becomuna_auth.claim_native_media_enforcements(
  p_limit integer
) RETURNS TABLE(enforcement_id uuid,action text,room_name text,participant_identity text,attempts integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid native media enforcement claim' USING ERRCODE='22023';
  END IF;

  INSERT INTO public.native_media_enforcements(id,room_instance_id,action,reason)
  SELECT gen_random_uuid(),mr.id,'close_room',
    CASE WHEN mr.closed_at IS NOT NULL OR pc.state IS DISTINCT FROM 'active' THEN 'room_closed'
         ELSE 'event_cancelled' END
    FROM public.native_meeting_room_instances mr
    JOIN public.provider_connections pc ON pc.id=mr.provider_connection_id
    JOIN public.event_virtual_meetings evm ON evm.id=mr.association_id
    JOIN public.calendar_events ce ON ce.id=evm.event_id
   WHERE mr.created_at > v_now - interval '7 days'
     AND (mr.closed_at IS NOT NULL OR pc.state IS DISTINCT FROM 'active'
       OR evm.detached_at IS NOT NULL OR ce.state='cancelled')
  ON CONFLICT (room_instance_id) WHERE action='close_room' DO NOTHING;

  INSERT INTO public.native_media_enforcements(id,room_instance_id,connection_id,action,reason)
  SELECT gen_random_uuid(),mr.id,mc.id,'remove_participant','connection_revoked'
    FROM public.native_meeting_connections mc
    JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
   WHERE mr.created_at > v_now - interval '7 days'
     AND mc.revoked_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.native_media_enforcements e
       WHERE e.room_instance_id=mr.id AND e.action='close_room')
  ON CONFLICT (connection_id) WHERE action='remove_participant' DO NOTHING;

  RETURN QUERY
  WITH due AS (
    SELECT e.id FROM public.native_media_enforcements e
     WHERE e.completed_at IS NULL AND e.attempts < 20
       AND (e.last_attempted_at IS NULL OR e.last_attempted_at <= v_now
         - least(interval '10 minutes', interval '30 seconds' * power(2,greatest(e.attempts-1,0))::integer))
     ORDER BY e.requested_at,e.id
     LIMIT p_limit
     FOR UPDATE OF e SKIP LOCKED
  ), leased AS (
    UPDATE public.native_media_enforcements e
       SET attempts=e.attempts+1,last_attempted_at=v_now
      FROM due WHERE e.id=due.id
    RETURNING e.id,e.action,e.room_instance_id,e.connection_id,e.attempts
  )
  SELECT l.id,l.action,mr.provider_room_name,mc.provider_identity,l.attempts
    FROM leased l
    JOIN public.native_meeting_room_instances mr ON mr.id=l.room_instance_id
    LEFT JOIN public.native_meeting_connections mc ON mc.id=l.connection_id
   ORDER BY l.id;
END $$;

CREATE FUNCTION becomuna_auth.complete_native_media_enforcement(p_enforcement uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  UPDATE public.native_media_enforcements e
     SET completed_at=coalesce(e.completed_at,greatest(clock_timestamp(),e.requested_at))
   WHERE e.id=p_enforcement
  RETURNING e.id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Native media enforcement not found' USING ERRCODE='42501';
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION becomuna_auth.claim_native_meeting_recordings(
  p_limit integer
) RETURNS TABLE(recording_id uuid,action text,egress_id text,object_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid native meeting recording claim' USING ERRCODE='22023';
  END IF;
  UPDATE public.native_meeting_recordings r SET state='failed',failure='The recording did not start.'
   WHERE r.state='starting'
     AND r.requested_at < v_now - interval '2 minutes';

  RETURN QUERY
  WITH due AS (
    SELECT r.id,
      CASE
        WHEN r.state='available' THEN 'delete'
        WHEN r.state='recording' AND (mr.closed_at IS NOT NULL OR a.detached_at IS NOT NULL
          OR ce.state='cancelled' OR ce.ends_at < v_now - interval '30 minutes') THEN 'stop'
        ELSE 'check' END AS action
      FROM public.native_meeting_recordings r
      JOIN public.native_meeting_room_instances mr ON mr.id=r.room_instance_id
      JOIN public.event_virtual_meetings a ON a.id=mr.association_id
      JOIN public.calendar_events ce ON ce.id=r.calendar_event_id
     WHERE (r.leased_until IS NULL OR r.leased_until <= v_now)
       AND r.attempts < 200
       AND ((r.state IN ('recording','stopping'))
         OR (r.state='available' AND r.expires_at <= v_now))
     ORDER BY r.requested_at,r.id
     LIMIT p_limit
     FOR UPDATE OF r SKIP LOCKED)
  UPDATE public.native_meeting_recordings r
     SET leased_until=v_now + interval '30 seconds',attempts=r.attempts+1
    FROM due
   WHERE r.id=due.id
  RETURNING r.id,due.action,r.egress_id,r.object_key;
END $$;

CREATE FUNCTION becomuna_auth.complete_native_meeting_recording(
  p_recording uuid,p_outcome text,
  p_started_at timestamptz,p_ended_at timestamptz,p_size bigint,p_duration_ms bigint,p_failure text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_state text;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('active','stopping','complete','failed','deleted') THEN
    RAISE EXCEPTION 'Invalid native meeting recording outcome' USING ERRCODE='22023';
  END IF;
  SELECT r.state INTO v_state FROM public.native_meeting_recordings r
   WHERE r.id=p_recording FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid native meeting recording' USING ERRCODE='22023';
  END IF;
  IF p_outcome='deleted' THEN
    IF v_state<>'available' THEN
      RAISE EXCEPTION 'Invalid native meeting recording outcome' USING ERRCODE='22023';
    END IF;
    UPDATE public.native_meeting_recordings SET state='expired',deleted_at=v_now,leased_until=NULL
     WHERE id=p_recording;
    RETURN 'expired';
  END IF;
  IF v_state NOT IN ('recording','stopping') THEN
    -- A finished recording stays as it is; a repeated report is harmless.
    RETURN v_state;
  END IF;
  IF p_outcome='active' THEN
    UPDATE public.native_meeting_recordings
       SET recording_started_at=coalesce(recording_started_at,p_started_at),
           leased_until=v_now + interval '15 seconds',attempts=0
     WHERE id=p_recording;
    RETURN v_state;
  ELSIF p_outcome='stopping' THEN
    UPDATE public.native_meeting_recordings
       SET state='stopping',leased_until=v_now + interval '15 seconds',attempts=0
     WHERE id=p_recording;
    RETURN 'stopping';
  ELSIF p_outcome='complete' THEN
    UPDATE public.native_meeting_recordings
       SET state='available',recording_started_at=coalesce(recording_started_at,p_started_at),
           ended_at=coalesce(p_ended_at,v_now),size_bytes=p_size,duration_ms=p_duration_ms,
           expires_at=coalesce(p_ended_at,v_now) + interval '90 days',leased_until=NULL,attempts=0
     WHERE id=p_recording;
    RETURN 'available';
  END IF;
  UPDATE public.native_meeting_recordings
     SET state='failed',ended_at=coalesce(p_ended_at,v_now),
         failure=coalesce(nullif(left(btrim(coalesce(p_failure,'')),200),''),'The recording failed.'),
         leased_until=NULL
   WHERE id=p_recording;
  RETURN 'failed';
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_media') THEN
    CREATE ROLE becomuna_api_media NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_media'
      AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app','becomuna_api_media','MEMBER')
    OR pg_has_role('becomuna_api_media','becomuna_app','MEMBER')
    OR pg_has_role('becomuna_api_media','becomuna_realtime_worker','MEMBER') THEN
    RAISE EXCEPTION 'unsafe API media role';
  END IF;
  -- An installation that creates the login later grants this with
  -- becomuna_app; without it rooms are not closed and recordings not followed.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles held ON held.oid=m.roleid AND held.rolname='becomuna_api_media'
      JOIN pg_roles login ON login.oid=m.member AND login.rolname='becomuna_api_runtime'
      WHERE m.set_option) THEN
    GRANT becomuna_api_media TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE;
  END IF;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_native_media_observation(text,text,timestamptz,text,text,text,text,text,text),
  becomuna_auth.claim_native_media_enforcements(integer),
  becomuna_auth.complete_native_media_enforcement(uuid),
  becomuna_auth.claim_native_meeting_recordings(integer),
  becomuna_auth.complete_native_meeting_recording(uuid,text,timestamptz,timestamptz,bigint,bigint,text)
FROM PUBLIC,becomuna_app;
REVOKE USAGE ON SCHEMA becomuna_auth FROM becomuna_realtime_worker;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_api_media;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_native_media_observation(text,text,timestamptz,text,text,text,text,text,text),
  becomuna_auth.claim_native_media_enforcements(integer),
  becomuna_auth.complete_native_media_enforcement(uuid),
  becomuna_auth.claim_native_meeting_recordings(integer),
  becomuna_auth.complete_native_meeting_recording(uuid,text,timestamptz,timestamptz,bigint,bigint,text)
TO becomuna_api_media;
