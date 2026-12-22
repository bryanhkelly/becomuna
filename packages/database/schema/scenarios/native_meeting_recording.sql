-- Native meeting recording (migration 0174). Included inside the
-- resource-grant scenario transaction after appointment_video.sql, reusing
-- the Local consumer organization: person 4 organizes its events and person
-- 5 is invited here. Everything rolls back.

DO $$
BEGIN
  IF has_table_privilege('becomuna_app','public.native_meeting_recordings','SELECT')
    OR has_table_privilege('becomuna_realtime_worker','public.native_meeting_recordings','SELECT')
    OR has_function_privilege('becomuna_app','becomuna_auth.native_recording_open_room(uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.native_recording_access(uuid,text,uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.require_native_recording_access(uuid,text,text,uuid,uuid,uuid,uuid,boolean)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.claim_native_meeting_recordings(uuid,integer)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.complete_native_meeting_recording(uuid,uuid,text,timestamptz,timestamptz,bigint,bigint,text)','EXECUTE')
    OR has_function_privilege('becomuna_realtime_worker','becomuna_auth.begin_meeting_recording(uuid,text,text,uuid,uuid,uuid,uuid,uuid,text)','EXECUTE')
    OR NOT has_function_privilege('becomuna_realtime_worker','becomuna_auth.claim_native_meeting_recordings(uuid,integer)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.begin_meeting_recording(uuid,text,text,uuid,uuid,uuid,uuid,uuid,text)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.authorize_meeting_recording_download(uuid,text,text,uuid,uuid,uuid,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'native meeting recording privileges mismatch';
  END IF;
END $$;

-- An invited event in progress; person 5 is invited.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3200000-0000-4000-8000-000000000140','f3200000-0000-4000-8000-000000000016','Recorded talk','community_event',now()-interval '5 minutes',now()+interval '1 hour','scheduled');
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,organizer_person_id,revision) VALUES
  ('f3200000-0000-4000-8000-000000000140','f3200000-0000-4000-8000-000000000140','Recorded talk','community','invited','published','f3200000-0000-4000-8000-000000000004',1);
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('f3200000-0000-4000-8000-000000000141','f3200000-0000-4000-8000-000000000140','f3200000-0000-4000-8000-000000000005','invitee','accepted',now());

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  PERFORM becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000140');
  -- Nothing to record until somebody opens the room.
  SELECT * INTO r FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL);
  IF r.recording OR r.can_record THEN
    RAISE EXCEPTION 'recording state before the room mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000142','room');
    RAISE EXCEPTION 'recording without a room was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM becomuna_auth.authorize_organization_event_meeting_join(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000140',
    'f3200000-0000-4000-8000-000000000143');
  SELECT * INTO r FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL);
  IF r.recording OR NOT r.can_record THEN
    RAISE EXCEPTION 'organizer recording state mismatch';
  END IF;
END $$;

-- An invitee is told, but neither records nor lists; an outsider sees nothing.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO r FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL);
  IF r.recording OR r.can_record THEN
    RAISE EXCEPTION 'invitee recording state mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000144','room');
    RAISE EXCEPTION 'invitee started a recording';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.meeting_recordings(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL);
    RAISE EXCEPTION 'invitee listed recordings';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000032','fixture-resource-3','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL);
  RAISE EXCEPTION 'outsider read the recording state';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- The organizer starts a recording; the provider accepts it.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO r FROM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000145','room');
  IF r.recording_id<>'f3200000-0000-4000-8000-000000000145' OR r.state<>'starting'
    OR r.object_key<>'recordings/f3200000-0000-4000-8000-000000000002/f3200000-0000-4000-8000-000000000145.mp4'
    OR r.provider_room_name !~ '^bc-room-[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'begin recording mismatch: %',row_to_json(r);
  END IF;
  -- The same command again returns the same recording.
  IF (SELECT count(*) FROM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000145','room') x WHERE x.state='starting')<>1 THEN
    RAISE EXCEPTION 'begin recording replay mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000146','room');
    RAISE EXCEPTION 'a second recording was started';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.confirm_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000145','not-an-egress');
    RAISE EXCEPTION 'invalid egress accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  IF becomuna_auth.confirm_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000145','EG_fixture145')<>'recording' THEN
    RAISE EXCEPTION 'confirm recording mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.meeting_recordings(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL) x
      WHERE x.state='recording' AND x.started_by_name IS NOT NULL)<>1 THEN
    RAISE EXCEPTION 'organizer recordings mismatch';
  END IF;
  -- A recording is downloadable only once it is available.
  BEGIN
    PERFORM becomuna_auth.authorize_meeting_recording_download(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000145');
    RAISE EXCEPTION 'a running recording was downloadable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- Everyone in the meeting is told it is being recorded.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  IF NOT (SELECT recording FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL)) THEN
    RAISE EXCEPTION 'invitee was not told of the recording';
  END IF;
END $$;
RESET ROLE;

-- The worker follows it at the provider; a lease is not handed out twice.
CREATE TEMP TABLE recording_scope ON COMMIT DROP AS
  SELECT provider_connection_id FROM native_meeting_recordings
   WHERE id='f3200000-0000-4000-8000-000000000145';
GRANT SELECT ON recording_scope TO becomuna_realtime_worker;
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_connection uuid := (SELECT provider_connection_id FROM recording_scope);
  r record;
BEGIN
  BEGIN
    PERFORM becomuna_auth.claim_native_meeting_recordings(v_connection,0);
    RAISE EXCEPTION 'invalid claim limit accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  SELECT * INTO STRICT r FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
   WHERE c.recording_id='f3200000-0000-4000-8000-000000000145';
  IF r.action<>'check' OR r.egress_id<>'EG_fixture145' THEN
    RAISE EXCEPTION 'recording claim mismatch: %',row_to_json(r);
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
     WHERE c.recording_id='f3200000-0000-4000-8000-000000000145') THEN
    RAISE EXCEPTION 'recording lease handed out twice';
  END IF;
  IF becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
      'active',now(),NULL,NULL,NULL,NULL)<>'recording' THEN
    RAISE EXCEPTION 'active outcome mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
      'finished',NULL,NULL,NULL,NULL,NULL);
    RAISE EXCEPTION 'invalid outcome accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.complete_native_meeting_recording(gen_random_uuid(),'f3200000-0000-4000-8000-000000000145',
      'complete',NULL,now(),1,1,NULL);
    RAISE EXCEPTION 'another provider connection completed the recording';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END $$;
RESET ROLE;

-- 0178: a long recording is not abandoned. A successful check resets the
-- attempt count, so a recording past 200 checks is still claimed.
UPDATE native_meeting_recordings SET attempts=199,leased_until=NULL
 WHERE id='f3200000-0000-4000-8000-000000000145';
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_connection uuid := (SELECT provider_connection_id FROM recording_scope);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
     WHERE c.recording_id='f3200000-0000-4000-8000-000000000145') THEN
    RAISE EXCEPTION 'recording at 199 attempts was not claimed';
  END IF;
  PERFORM becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
    'active',NULL,NULL,NULL,NULL,NULL);
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT attempts FROM native_meeting_recordings WHERE id='f3200000-0000-4000-8000-000000000145')<>0 THEN
    RAISE EXCEPTION 'a successful check did not reset the recording attempts';
  END IF;
END $$;
UPDATE native_meeting_recordings SET leased_until=NULL WHERE id='f3200000-0000-4000-8000-000000000145';

-- The organizer stops it; the worker records the stored file.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.stop_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL);
  IF r.recording_id<>'f3200000-0000-4000-8000-000000000145' OR r.egress_id<>'EG_fixture145' THEN
    RAISE EXCEPTION 'stop recording mismatch';
  END IF;
END $$;
RESET ROLE;
UPDATE native_meeting_recordings SET leased_until=NULL WHERE id='f3200000-0000-4000-8000-000000000145';
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_connection uuid := (SELECT provider_connection_id FROM recording_scope);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
     WHERE c.recording_id='f3200000-0000-4000-8000-000000000145' AND c.action='check') THEN
    RAISE EXCEPTION 'stopping recording was not checked';
  END IF;
  IF becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
      'complete',now()-interval '20 minutes',now()-interval '1 minute',1048576,1140000,NULL)<>'available' THEN
    RAISE EXCEPTION 'complete outcome mismatch';
  END IF;
  -- A repeated report leaves it as it is.
  IF becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
      'failed',NULL,NULL,NULL,NULL,'late')<>'available' THEN
    RAISE EXCEPTION 'repeated outcome mismatch';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM native_meeting_recordings
      WHERE id='f3200000-0000-4000-8000-000000000145' AND state='available'
        AND size_bytes=1048576 AND duration_ms=1140000 AND stopped_by='f3200000-0000-4000-8000-000000000004'
        AND expires_at BETWEEN now()+interval '89 days' AND now()+interval '90 days')<>1 THEN
    RAISE EXCEPTION 'available recording mismatch';
  END IF;
END $$;

-- Only organizers download it.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF becomuna_auth.authorize_meeting_recording_download(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000145')
    <>'recordings/f3200000-0000-4000-8000-000000000002/f3200000-0000-4000-8000-000000000145.mp4' THEN
    RAISE EXCEPTION 'download key mismatch';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  PERFORM becomuna_auth.authorize_meeting_recording_download(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000145');
  RAISE EXCEPTION 'invitee downloaded a recording';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- A second recording stops itself when the video is removed.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  PERFORM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000140',NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000147','room');
  PERFORM becomuna_auth.confirm_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000147','EG_fixture147');
  PERFORM becomuna_auth.detach_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000140');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_connection uuid := (SELECT provider_connection_id FROM recording_scope);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
     WHERE c.recording_id='f3200000-0000-4000-8000-000000000147' AND c.action='stop'
       AND c.egress_id='EG_fixture147') THEN
    RAISE EXCEPTION 'recording of removed video was not stopped';
  END IF;
  IF becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000147',
      'stopping',NULL,NULL,NULL,NULL,NULL)<>'stopping'
    OR becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000147',
      'failed',NULL,now(),NULL,NULL,'Storage refused the upload.')<>'failed' THEN
    RAISE EXCEPTION 'stop and failure outcomes mismatch';
  END IF;
END $$;
RESET ROLE;

-- A start the provider never confirmed fails; an expired file is deleted.
INSERT INTO native_meeting_recordings(id,organization_id,calendar_event_id,room_instance_id,
    provider_connection_id,object_key,state,started_by,mode,requested_at)
  SELECT 'f3200000-0000-4000-8000-000000000148',organization_id,calendar_event_id,room_instance_id,
    provider_connection_id,'recordings/f3200000-0000-4000-8000-000000000002/f3200000-0000-4000-8000-000000000148.mp4',
    'starting',started_by,'room',now()-interval '3 minutes'
    FROM native_meeting_recordings WHERE id='f3200000-0000-4000-8000-000000000145';
UPDATE native_meeting_recordings SET expires_at=now()-interval '1 second'
 WHERE id='f3200000-0000-4000-8000-000000000145';
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_connection uuid := (SELECT provider_connection_id FROM recording_scope);
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
   WHERE c.recording_id='f3200000-0000-4000-8000-000000000145';
  IF r.action<>'delete' THEN
    RAISE EXCEPTION 'expired recording was not deleted';
  END IF;
  IF becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
      'deleted',NULL,NULL,NULL,NULL,NULL)<>'expired' THEN
    RAISE EXCEPTION 'deleted outcome mismatch';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT state FROM native_meeting_recordings WHERE id='f3200000-0000-4000-8000-000000000148')<>'failed'
    OR (SELECT state FROM native_meeting_recordings WHERE id='f3200000-0000-4000-8000-000000000145')<>'expired'
    OR (SELECT deleted_at FROM native_meeting_recordings WHERE id='f3200000-0000-4000-8000-000000000145') IS NULL THEN
    RAISE EXCEPTION 'failed start or expiry mismatch';
  END IF;
  IF (SELECT count(*) FROM audit_events WHERE object_id='f3200000-0000-4000-8000-000000000140'
      AND action IN ('meeting.native.recording.started','meeting.native.recording.stopped',
        'meeting.native.recording.downloaded'))<>4 THEN
    RAISE EXCEPTION 'recording audit mismatch';
  END IF;
END $$;

-- An organization event's meeting host: by default the organizer who made
-- it; an organizer assigns another person in the operation, who then runs
-- the meeting and may record; assigning the organizer returns to the default.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.organization_event_meeting_host_of('f3200000-0000-4000-8000-000000000140');
  IF r.person_id<>'f3200000-0000-4000-8000-000000000004' OR r.assigned THEN
    RAISE EXCEPTION 'default meeting host mismatch: %',row_to_json(r);
  END IF;
  BEGIN
    PERFORM becomuna_auth.set_organization_event_meeting_host(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000140',
      gen_random_uuid());
    RAISE EXCEPTION 'an unknown person became host';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  SELECT * INTO STRICT r FROM becomuna_auth.set_organization_event_meeting_host(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000140',
    'f3200000-0000-4000-8000-000000000005');
  IF r.person_id<>'f3200000-0000-4000-8000-000000000005' OR NOT r.assigned THEN
    RAISE EXCEPTION 'assigned meeting host mismatch: %',row_to_json(r);
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  -- The host lists recordings (recorders only) but cannot assign the host.
  PERFORM becomuna_auth.meeting_recordings(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','event','f3200000-0000-4000-8000-000000000140',
    NULL,NULL,NULL);
  IF EXISTS(SELECT 1 FROM becomuna_auth.organization_event_meeting_host_of('f3200000-0000-4000-8000-000000000140')) THEN
    RAISE EXCEPTION 'the host read the host assignment';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.set_organization_event_meeting_host(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000140',
    'f3200000-0000-4000-8000-000000000004');
  IF r.assigned THEN
    RAISE EXCEPTION 'returning to the organizer kept an assignment';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM audit_events WHERE action='organization_event.meeting_host_assigned'
      AND object_id='f3200000-0000-4000-8000-000000000140')<>2 THEN
    RAISE EXCEPTION 'meeting host audit mismatch';
  END IF;
END $$;

-- Appointments: the owner records; an invitee who accepted is told; one who
-- declined is not part of it. Calendar 130 belongs to person 4
-- (appointment_video.sql).
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3200000-0000-4000-8000-000000000150','f3200000-0000-4000-8000-000000000130','Recorded advising','meeting',
   now()-interval '1 minute',now()+interval '1 hour','scheduled');
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('f3200000-0000-4000-8000-000000000151','f3200000-0000-4000-8000-000000000150',
   'f3200000-0000-4000-8000-000000000004','organizer',NULL,NULL),
  ('f3200000-0000-4000-8000-000000000152','f3200000-0000-4000-8000-000000000150',
   'f3200000-0000-4000-8000-000000000003','invitee','accepted',now()),
  ('f3200000-0000-4000-8000-000000000153','f3200000-0000-4000-8000-000000000150',
   'f3200000-0000-4000-8000-000000000005','invitee','declined',now());
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  PERFORM becomuna_auth.provision_appointment_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000150');
  PERFORM * FROM becomuna_auth.authorize_appointment_meeting_join(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000150',
    'f3200000-0000-4000-8000-000000000154');
  -- The owner has a join credential but the provider has not seen them join.
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','appointment','f3200000-0000-4000-8000-000000000150',
      NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000160','host');
    RAISE EXCEPTION 'a host recording started without the host';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  SELECT * INTO STRICT r FROM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','appointment','f3200000-0000-4000-8000-000000000150',
    NULL,NULL,NULL,'f3200000-0000-4000-8000-000000000155','room');
  IF r.state<>'starting'
    OR r.object_key<>'recordings/f3200000-0000-4000-8000-000000000002/f3200000-0000-4000-8000-000000000155.mp4' THEN
    RAISE EXCEPTION 'appointment recording mismatch: %',row_to_json(r);
  END IF;
  PERFORM becomuna_auth.confirm_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000155','EG_fixture155');
  -- An appointment is not an organization event, and the reverse.
  BEGIN
    PERFORM becomuna_auth.meeting_recording_state(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','event','f3200000-0000-4000-8000-000000000150',
      NULL,NULL,NULL);
    RAISE EXCEPTION 'an appointment was read as an organization event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.meeting_recording_state(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','appointment','f3200000-0000-4000-8000-000000000140',
      NULL,NULL,NULL);
    RAISE EXCEPTION 'an organization event was read as an appointment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.meeting_recording_state(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','webinar','f3200000-0000-4000-8000-000000000150',
      NULL,NULL,NULL);
    RAISE EXCEPTION 'an unknown meeting kind was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000032','fixture-resource-3','appointment','f3200000-0000-4000-8000-000000000150',
    NULL,NULL,NULL);
  IF NOT r.recording OR r.can_record THEN
    RAISE EXCEPTION 'appointment invitee recording state mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.stop_meeting_recording(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','appointment','f3200000-0000-4000-8000-000000000150',
      NULL,NULL,NULL);
    RAISE EXCEPTION 'appointment invitee stopped the recording';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  PERFORM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','appointment','f3200000-0000-4000-8000-000000000150',
    NULL,NULL,NULL);
  RAISE EXCEPTION 'a declined invitee read the recording state';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.stop_meeting_recording(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','appointment','f3200000-0000-4000-8000-000000000150',
      NULL,NULL,NULL) x WHERE x.recording_id='f3200000-0000-4000-8000-000000000155' AND x.egress_id='EG_fixture155')<>1 THEN
    RAISE EXCEPTION 'appointment stop mismatch';
  END IF;
END $$;

-- Class Sessions: session managers record in their selected workspace; the
-- enrolled learner is told. Occurrence 060 (calendar event 018) is taught by
-- person 4; person 5 is enrolled (native_meeting_join.sql).
DO $$
BEGIN
  PERFORM becomuna_auth.provision_class_session_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
DECLARE
  r record;
BEGIN
  PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,
    'f3200000-0000-4000-8000-000000000156');
  SELECT * INTO STRICT r FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','session','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
  IF r.recording OR r.can_record THEN
    RAISE EXCEPTION 'learner recording state mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','session','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,
      'f3200000-0000-4000-8000-000000000157','host');
    RAISE EXCEPTION 'a learner started a recording';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  -- Another organization's workspace is not this session's.
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','session','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000003','f3200000-0000-4000-8000-000000000014',NULL,
      'f3200000-0000-4000-8000-000000000158','host');
    RAISE EXCEPTION 'a session was recorded from another workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.begin_meeting_recording(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','session','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,
      'f3200000-0000-4000-8000-000000000159','room');
    RAISE EXCEPTION 'a whole Class Session was recorded';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  SELECT * INTO STRICT r FROM becomuna_auth.meeting_recording_state(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','session','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
  IF NOT r.can_record OR r.room_allowed OR r.mode IS NOT NULL THEN
    RAISE EXCEPTION 'teacher recording state mismatch: %',row_to_json(r);
  END IF;
  PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,
    'f3200000-0000-4000-8000-000000000161');
END $$;
-- The provider saw the teacher join.
RESET ROLE;
INSERT INTO public.native_media_observations(id,room_instance_id,provider_connection_id,connection_id,
  provider_event_id,event_kind,provider_room_sid,provider_participant_sid,occurred_at,payload_digest,signal_hash)
SELECT gen_random_uuid(),c.room_instance_id,mr.provider_connection_id,c.id,'recording-host-join','participant_joined',
  'RM_recording','PA_recording_host',clock_timestamp(),repeat('a',64),repeat('c',64)
  FROM public.native_meeting_connections c
  JOIN public.native_meeting_room_instances mr ON mr.id=c.room_instance_id
  JOIN public.event_virtual_meetings ev ON ev.id=mr.association_id
  JOIN public.class_sessions s ON s.event_id=ev.event_id
 WHERE s.id='f3200000-0000-4000-8000-000000000060' AND mr.closed_at IS NULL
   AND c.actor_person_id='f3200000-0000-4000-8000-000000000004' AND c.revoked_at IS NULL
 ORDER BY c.authorized_at DESC LIMIT 1;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.begin_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','session','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,
    'f3200000-0000-4000-8000-000000000159','host');
  IF r.mode<>'host' OR r.provider_identity IS NULL THEN
    RAISE EXCEPTION 'host recording mismatch: %',row_to_json(r);
  END IF;
  IF r.state<>'starting' OR r.provider_connection_id<>'f3200000-0000-4000-8000-000000000074'
    OR r.object_key<>'recordings/f3200000-0000-4000-8000-000000000002/f3200000-0000-4000-8000-000000000159.mp4' THEN
    RAISE EXCEPTION 'session recording mismatch: %',row_to_json(r);
  END IF;
  PERFORM becomuna_auth.confirm_meeting_recording(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000159','EG_fixture159');
  IF (SELECT count(*) FROM becomuna_auth.meeting_recordings(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','session','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL) x
      WHERE x.recording_id='f3200000-0000-4000-8000-000000000159' AND x.state='recording'
        AND x.mode='host' AND x.recorded_name IS NOT NULL)<>1 THEN
    RAISE EXCEPTION 'session recordings mismatch';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  IF NOT (SELECT recording AND mode='host' FROM becomuna_auth.meeting_recording_state(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','session','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL)) THEN
    RAISE EXCEPTION 'learner was not told of the recording';
  END IF;
  BEGIN
    PERFORM becomuna_auth.meeting_recordings(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','session','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
    RAISE EXCEPTION 'a learner listed recordings';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM audit_events WHERE action='meeting.native.recording.started'
      AND object_id IN ('f3200000-0000-4000-8000-000000000150','f3200000-0000-4000-8000-000000000018')
      AND details->>'kind' IN ('appointment','session'))<>2 THEN
    RAISE EXCEPTION 'appointment and session recording audit mismatch';
  END IF;
END $$;

SELECT 'native meeting recording scenario passed' AS evidence;
