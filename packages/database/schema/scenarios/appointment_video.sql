-- Appointment video and calendar online markers (migration 0171). Included
-- inside the resource-grant scenario transaction after native_media_usage.sql.
-- Person 4 owns an appointment on their own calendar in operation 014, whose
-- organization 002 has active hosted video; person 3 accepted it and person
-- 5 declined it. Everything rolls back.

DO $$
BEGIN
  IF NOT has_function_privilege('becomuna_app','becomuna_auth.authorize_appointment_meeting_join(uuid,text,uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.my_calendar_online_meetings(uuid,text,uuid[])','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.appointment_meeting_state(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.appointment_meeting_access(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.lock_appointment_media(uuid,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'appointment video privileges mismatch';
  END IF;
END $$;

INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('f3200000-0000-4000-8000-000000000130','f3200000-0000-4000-8000-000000000014','Person 4','UTC',
   'f3200000-0000-4000-8000-000000000004');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3200000-0000-4000-8000-000000000131','f3200000-0000-4000-8000-000000000130','Advising','meeting',
   now()-interval '1 minute',now()+interval '1 hour','scheduled'),
  ('f3200000-0000-4000-8000-000000000132','f3200000-0000-4000-8000-000000000130','Later advising','meeting',
   now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('f3200000-0000-4000-8000-000000000133','f3200000-0000-4000-8000-000000000131',
   'f3200000-0000-4000-8000-000000000004','organizer',NULL,NULL),
  ('f3200000-0000-4000-8000-000000000134','f3200000-0000-4000-8000-000000000131',
   'f3200000-0000-4000-8000-000000000003','invitee','accepted',now()),
  ('f3200000-0000-4000-8000-000000000135','f3200000-0000-4000-8000-000000000131',
   'f3200000-0000-4000-8000-000000000005','invitee','declined',now()),
  ('f3200000-0000-4000-8000-000000000136','f3200000-0000-4000-8000-000000000132',
   'f3200000-0000-4000-8000-000000000003','invitee','accepted',now());

CREATE TEMP TABLE appointment_results(step text,value text) ON COMMIT DROP;
GRANT ALL ON appointment_results TO PUBLIC;

SET LOCAL ROLE becomuna_app;
-- The invitee sees no video yet and cannot manage it; the declined invitee
-- and an organization event id are not appointments they can reach.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO STRICT r FROM becomuna_auth.appointment_meeting_state('f3200000-0000-4000-8000-000000000032',
    'fixture-resource-3','f3200000-0000-4000-8000-000000000131');
  IF r.meeting_kind<>'none' OR r.can_manage OR r.can_join
    OR r.organization_id<>'f3200000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'appointment invitee state mismatch: %',row_to_json(r);
  END IF;
  BEGIN
    PERFORM becomuna_auth.provision_appointment_native_meeting('f3200000-0000-4000-8000-000000000032',
      'fixture-resource-3','f3200000-0000-4000-8000-000000000131');
    RAISE EXCEPTION 'invitee added appointment video';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.appointment_meeting_state('f3200000-0000-4000-8000-000000000032',
      'fixture-resource-3','f3200000-0000-4000-8000-000000000091');
    RAISE EXCEPTION 'an organization event read as an appointment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  PERFORM * FROM becomuna_auth.appointment_meeting_state('f3200000-0000-4000-8000-000000000040',
    'fixture-resource-5','f3200000-0000-4000-8000-000000000131');
  RAISE EXCEPTION 'declined invitee read appointment video';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- The owner adds video (idempotently) to both appointments.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
INSERT INTO appointment_results
  SELECT 'provisioned',becomuna_auth.provision_appointment_native_meeting('f3200000-0000-4000-8000-000000000036',
    'fixture-resource-4','f3200000-0000-4000-8000-000000000131')::text;
INSERT INTO appointment_results
  SELECT 'again',becomuna_auth.provision_appointment_native_meeting('f3200000-0000-4000-8000-000000000036',
    'fixture-resource-4','f3200000-0000-4000-8000-000000000131')::text;
SELECT becomuna_auth.provision_appointment_native_meeting('f3200000-0000-4000-8000-000000000036',
  'fixture-resource-4','f3200000-0000-4000-8000-000000000132');
INSERT INTO appointment_results
  SELECT 'owner',participation FROM becomuna_auth.authorize_appointment_meeting_join(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000131',
    'f3200000-0000-4000-8000-000000000137');

SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
INSERT INTO appointment_results
  SELECT 'invitee',participation FROM becomuna_auth.authorize_appointment_meeting_join(
    'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000131',
    'f3200000-0000-4000-8000-000000000138');
INSERT INTO appointment_results
  SELECT 'markers',string_agg(event_id::text||':'||kind,',' ORDER BY event_id)
    FROM becomuna_auth.my_calendar_online_meetings('f3200000-0000-4000-8000-000000000032','fixture-resource-3',
      ARRAY['f3200000-0000-4000-8000-000000000131','f3200000-0000-4000-8000-000000000132',
        'f3200000-0000-4000-8000-000000000139']::uuid[]);
DO $$
BEGIN
  -- The later appointment is not open yet.
  PERFORM * FROM becomuna_auth.authorize_appointment_meeting_join(
    'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000132',
    'f3200000-0000-4000-8000-000000000139');
  RAISE EXCEPTION 'joined an appointment before it opened';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
DO $$
BEGIN
  PERFORM * FROM becomuna_auth.my_calendar_online_meetings('f3200000-0000-4000-8000-000000000032',
    'fixture-resource-3',array_fill('f3200000-0000-4000-8000-000000000131'::uuid,ARRAY[201]));
  RAISE EXCEPTION 'oversized marker request accepted';
EXCEPTION WHEN invalid_parameter_value THEN NULL;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
INSERT INTO appointment_results
  SELECT 'declined-markers',count(*)::text
    FROM becomuna_auth.my_calendar_online_meetings('f3200000-0000-4000-8000-000000000040','fixture-resource-5',
      ARRAY['f3200000-0000-4000-8000-000000000131']::uuid[]);

-- The owner removes the video; the invitee can no longer join.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
SELECT becomuna_auth.detach_appointment_native_meeting('f3200000-0000-4000-8000-000000000036',
  'fixture-resource-4','f3200000-0000-4000-8000-000000000131');
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
INSERT INTO appointment_results
  SELECT 'after',meeting_kind FROM becomuna_auth.appointment_meeting_state('f3200000-0000-4000-8000-000000000032',
    'fixture-resource-3','f3200000-0000-4000-8000-000000000131');
DO $$
BEGIN
  PERFORM * FROM becomuna_auth.authorize_appointment_meeting_join(
    'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000131',
    'f3200000-0000-4000-8000-000000000139');
  RAISE EXCEPTION 'joined after the video was removed';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT value FROM appointment_results WHERE step='provisioned')<>(SELECT value FROM appointment_results WHERE step='again')
    OR (SELECT value FROM appointment_results WHERE step='owner')<>'presenter'
    OR (SELECT value FROM appointment_results WHERE step='invitee')<>'participant'
    OR (SELECT value FROM appointment_results WHERE step='markers')<>
      'f3200000-0000-4000-8000-000000000131:appointment,f3200000-0000-4000-8000-000000000132:appointment'
    OR (SELECT value FROM appointment_results WHERE step='declined-markers')<>'0'
    OR (SELECT value FROM appointment_results WHERE step='after')<>'none'
    OR (SELECT owner_id FROM public.native_meeting_room_instances mr
        JOIN public.event_virtual_meetings a ON a.id=mr.association_id
        WHERE a.event_id='f3200000-0000-4000-8000-000000000131')<>'f3200000-0000-4000-8000-000000000002'
    OR EXISTS(SELECT 1 FROM public.native_meeting_connections mc
        JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
        JOIN public.event_virtual_meetings a ON a.id=mr.association_id
        WHERE a.event_id='f3200000-0000-4000-8000-000000000131' AND mc.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'appointment video mismatch: %',(SELECT json_agg(r) FROM appointment_results r);
  END IF;
END $$;

-- The day-ahead reminder for the later appointment, which still has video,
-- says it is online; the removed one's does not apply (it starts now).
SELECT becomuna_auth.issue_calendar_reminders(1000);
DO $$
BEGIN
  IF (SELECT payload->>'online' FROM public.notifications
       WHERE person_id='f3200000-0000-4000-8000-000000000003' AND kind='reminder'
         AND payload->>'eventId'='f3200000-0000-4000-8000-000000000132')
     IS DISTINCT FROM 'true'
    OR becomuna_auth.calendar_event_has_native_video('f3200000-0000-4000-8000-000000000131')
    OR has_function_privilege('becomuna_app','becomuna_auth.calendar_event_has_native_video(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'online reminder mismatch: %',(SELECT json_agg(payload) FROM public.notifications
      WHERE person_id='f3200000-0000-4000-8000-000000000003' AND kind='reminder');
  END IF;
END $$;

SELECT 'appointment video scenario passed' AS evidence;
