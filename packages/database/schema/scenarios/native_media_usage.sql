-- Native media usage and monthly caps (migration 0170). Included inside the
-- resource-grant scenario transaction after
-- organization_event_meeting_participation.sql. Person 4 manages
-- organization 002, whose event rooms these are; person 5 does not.
-- Everything rolls back.

DO $$
BEGIN
  IF NOT has_function_privilege('becomuna_app','becomuna_auth.read_native_media_usage(uuid,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_native_media_usage_cap(uuid,text,uuid,integer,integer)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.require_native_media_usage_available(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.read_native_media_usage(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.native_media_usage_seconds(uuid,timestamptz,timestamptz,timestamptz)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.native_media_usage_period(uuid,timestamptz)','EXECUTE')
    OR has_table_privilege('becomuna_app','public.native_media_usage_caps','SELECT') THEN
    RAISE EXCEPTION 'native media usage privileges mismatch';
  END IF;
END $$;

-- Two connections of person 4 in an open room of organization 002: one for
-- spans in a future window, one that used nine minutes this month.
CREATE TEMP TABLE usage_fixture(room uuid,provider_connection uuid,future uuid,past uuid,t0 timestamptz)
  ON COMMIT DROP;
GRANT ALL ON usage_fixture TO PUBLIC;
INSERT INTO usage_fixture
SELECT mr.id,mr.provider_connection_id,gen_random_uuid(),gen_random_uuid(),
  date_trunc('minute',clock_timestamp())+interval '1 hour'
  FROM public.native_meeting_room_instances mr
 WHERE mr.owner_id='f3200000-0000-4000-8000-000000000002' AND mr.closed_at IS NULL
 ORDER BY mr.created_at,mr.id LIMIT 1;
INSERT INTO public.native_meeting_connections(id,room_instance_id,actor_person_id,auth_session_id,
  request_id,participation,provider_identity)
SELECT f.future,f.room,'f3200000-0000-4000-8000-000000000004'::uuid,'f3200000-0000-4000-8000-000000000036'::uuid,
  gen_random_uuid(),'participant','bc-participant-'||repeat('c',64) FROM usage_fixture f
UNION ALL
SELECT f.past,f.room,'f3200000-0000-4000-8000-000000000004'::uuid,'f3200000-0000-4000-8000-000000000036'::uuid,
  gen_random_uuid(),'participant','bc-participant-'||repeat('d',64) FROM usage_fixture f;

CREATE TEMP TABLE usage_before(seconds bigint) ON COMMIT DROP;
INSERT INTO usage_before SELECT becomuna_auth.native_media_usage_seconds(
  'f3200000-0000-4000-8000-000000000002',f.t0,f.t0+interval '3 hours',f.t0+interval '2 hours')
  FROM usage_fixture f;

INSERT INTO public.native_media_observations(id,room_instance_id,provider_connection_id,connection_id,
  provider_event_id,event_kind,provider_room_sid,provider_participant_sid,occurred_at,payload_digest,signal_hash)
SELECT gen_random_uuid(),f.room,f.provider_connection,o.connection,'usage-'||o.n,o.kind,'RM_usage','PA_usage_'||o.n,
  o.at,repeat('a',64),repeat('b',64)
  FROM usage_fixture f
  CROSS JOIN LATERAL (VALUES
    (f.future,1,'participant_joined',f.t0),
    (f.future,2,'participant_left',f.t0+interval '20 minutes'),
    (f.future,3,'participant_joined',f.t0+interval '30 minutes'),
    (f.future,4,'participant_connection_aborted',f.t0+interval '35 minutes'),
    (f.future,5,'participant_joined',f.t0+interval '60 minutes'),
    (f.past,6,'participant_joined',clock_timestamp()-interval '10 minutes'),
    (f.past,7,'participant_left',clock_timestamp()-interval '1 minute')
  ) o(connection,n,kind,at);

-- Spans: 20 + 5 minutes, then an open one to "now" (60 minutes); a later
-- window start clips the first span.
DO $$
DECLARE
  f usage_fixture;
  v_before bigint := (SELECT seconds FROM usage_before);
BEGIN
  SELECT * INTO STRICT f FROM usage_fixture;
  IF becomuna_auth.native_media_usage_seconds('f3200000-0000-4000-8000-000000000002',
       f.t0,f.t0+interval '3 hours',f.t0+interval '2 hours')-v_before<>5100
    -- Nothing counts past "now", even inside the window.
    OR becomuna_auth.native_media_usage_seconds('f3200000-0000-4000-8000-000000000002',
       f.t0,f.t0+interval '3 hours',f.t0)<>0
    OR becomuna_auth.native_media_usage_seconds('f3200000-0000-4000-8000-000000000001',
       f.t0,f.t0+interval '3 hours',f.t0+interval '2 hours')<>0 THEN
    RAISE EXCEPTION 'native media usage spans mismatch';
  END IF;
END $$;

-- A window starting ten minutes in loses those ten minutes.
DO $$
DECLARE
  f usage_fixture;
  v_full bigint;
  v_clipped bigint;
BEGIN
  SELECT * INTO STRICT f FROM usage_fixture;
  v_full := becomuna_auth.native_media_usage_seconds('f3200000-0000-4000-8000-000000000002',
    f.t0,f.t0+interval '3 hours',f.t0+interval '2 hours');
  v_clipped := becomuna_auth.native_media_usage_seconds('f3200000-0000-4000-8000-000000000002',
    f.t0+interval '10 minutes',f.t0+interval '3 hours',f.t0+interval '2 hours');
  IF v_full-v_clipped<>600 THEN
    RAISE EXCEPTION 'native media usage clipping mismatch';
  END IF;
END $$;

CREATE TEMP TABLE usage_reads(step text,used integer,cap integer,state text,revision integer) ON COMMIT DROP;
GRANT ALL ON usage_reads TO PUBLIC;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
INSERT INTO usage_reads SELECT 'start',used_minutes,cap_minutes,state,revision
  FROM becomuna_auth.read_native_media_usage('f3200000-0000-4000-8000-000000000036','fixture-resource-4',
    'f3200000-0000-4000-8000-000000000002');
RESET ROLE;

DO $$
DECLARE
  r usage_reads;
  v_cap integer;
BEGIN
  SELECT * INTO STRICT r FROM usage_reads WHERE step='start';
  -- Nine minutes this month at least, unless this runs in a month's first
  -- ten minutes.
  IF r.state<>'none' OR r.cap IS NOT NULL OR r.revision<>0
    OR (r.used<9 AND clock_timestamp()-date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        >interval '10 minutes') THEN
    RAISE EXCEPTION 'native media usage start mismatch: %',row_to_json(r);
  END IF;
END $$;

-- Someone else cannot read or set the organization's usage.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.read_native_media_usage('f3200000-0000-4000-8000-000000000040',
      'fixture-resource-5','f3200000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'outsider read usage';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000040',
      'fixture-resource-5','f3200000-0000-4000-8000-000000000002',100,0);
    RAISE EXCEPTION 'outsider set a usage cap';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.require_native_media_usage_available('f3200000-0000-4000-8000-000000000040',
      'fixture-resource-5',(SELECT past FROM usage_fixture));
    RAISE EXCEPTION 'outsider checked another person''s connection';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- The manager sets a cap well above usage, then at usage (reached: the
-- join check refuses), then within a fifth of it (warning), then clears it.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  v_used integer := (SELECT used FROM usage_reads WHERE step='start');
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
    'fixture-resource-4','f3200000-0000-4000-8000-000000000002',v_used+1000,0);
  IF r.state<>'within' OR r.cap_minutes<>v_used+1000 OR r.revision<>1 THEN
    RAISE EXCEPTION 'usage cap set mismatch';
  END IF;
  PERFORM becomuna_auth.require_native_media_usage_available('f3200000-0000-4000-8000-000000000036',
    'fixture-resource-4',(SELECT past FROM usage_fixture));
  BEGIN
    PERFORM * FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
      'fixture-resource-4','f3200000-0000-4000-8000-000000000002',50,0);
    RAISE EXCEPTION 'stale usage cap revision accepted';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
      'fixture-resource-4','f3200000-0000-4000-8000-000000000002',0,1);
    RAISE EXCEPTION 'zero usage cap accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  IF v_used>=1 THEN
    SELECT * INTO STRICT r FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
      'fixture-resource-4','f3200000-0000-4000-8000-000000000002',v_used,1);
    IF r.state<>'reached' OR r.revision<>2 THEN
      RAISE EXCEPTION 'usage cap reached mismatch';
    END IF;
    BEGIN
      PERFORM becomuna_auth.require_native_media_usage_available('f3200000-0000-4000-8000-000000000036',
        'fixture-resource-4',(SELECT past FROM usage_fixture));
      RAISE EXCEPTION 'join allowed past the usage cap';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM<>'native media usage limit reached' THEN RAISE; END IF;
    END;
  ELSE
    PERFORM * FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
      'fixture-resource-4','f3200000-0000-4000-8000-000000000002',v_used+2000,1);
  END IF;
  IF v_used>=4 THEN
    SELECT * INTO STRICT r FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
      'fixture-resource-4','f3200000-0000-4000-8000-000000000002',v_used*5/4,2);
    IF r.state<>'warning' OR r.revision<>3 THEN
      RAISE EXCEPTION 'usage cap warning mismatch: %',row_to_json(r);
    END IF;
  ELSE
    PERFORM * FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
      'fixture-resource-4','f3200000-0000-4000-8000-000000000002',v_used+3000,2);
  END IF;
  SELECT * INTO STRICT r FROM becomuna_auth.set_native_media_usage_cap('f3200000-0000-4000-8000-000000000036',
    'fixture-resource-4','f3200000-0000-4000-8000-000000000002',NULL,3);
  IF r.state<>'none' OR r.cap_minutes IS NOT NULL OR r.revision<>0 THEN
    RAISE EXCEPTION 'usage cap clear mismatch';
  END IF;
  PERFORM becomuna_auth.require_native_media_usage_available('f3200000-0000-4000-8000-000000000036',
    'fixture-resource-4',(SELECT past FROM usage_fixture));
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.audit_events WHERE action='meeting.native.usage_cap.configured'
       AND object_id='f3200000-0000-4000-8000-000000000002')<>4
    OR EXISTS(SELECT 1 FROM public.native_media_usage_caps) THEN
    RAISE EXCEPTION 'native media usage audit mismatch';
  END IF;
END $$;

SELECT 'native media usage scenario passed' AS evidence;
