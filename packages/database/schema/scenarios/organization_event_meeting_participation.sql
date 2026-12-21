-- Organization event meeting participation (migration 0169). Included inside
-- the resource-grant scenario transaction after native_media_enforcement.sql,
-- reusing its people, the Local consumer organization (person 4 organizes its
-- events), its active hosted account, operation and calendar. Person 5 is
-- given a role in the organization here so a members event admits them;
-- person 3 belongs to another organization. Everything rolls back.

DO $$
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.organization_event_meeting_access(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.organization_event_meeting_attendee(uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.organization_event_meeting_admission_eligibility(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.revoke_organization_event_meeting_connections(uuid,uuid,timestamptz)','EXECUTE')
    OR has_table_privilege('becomuna_app','public.organization_event_meeting_admissions','SELECT')
    OR has_table_privilege('becomuna_app','public.organization_event_meeting_settings','SELECT')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.authorize_organization_event_meeting_join(uuid,text,uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.decide_organization_event_meeting_admission(uuid,text,uuid,uuid,text,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'organization event meeting participation privileges mismatch';
  END IF;
END $$;

-- A members event and an invited event, both published and in progress.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3200000-0000-4000-8000-000000000110','f3200000-0000-4000-8000-000000000016','Members forum','community_event',now()-interval '5 minutes',now()+interval '1 hour','scheduled'),
  ('f3200000-0000-4000-8000-000000000111','f3200000-0000-4000-8000-000000000016','Invited panel','community_event',now()-interval '5 minutes',now()+interval '1 hour','scheduled');
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,organizer_person_id,revision) VALUES
  ('f3200000-0000-4000-8000-000000000110','f3200000-0000-4000-8000-000000000110','Members forum','organization','members','published','f3200000-0000-4000-8000-000000000004',1),
  ('f3200000-0000-4000-8000-000000000111','f3200000-0000-4000-8000-000000000111','Invited panel','community','invited','published','f3200000-0000-4000-8000-000000000004',1);
INSERT INTO roles(id,code,name) VALUES
  ('f3200000-0000-4000-8000-000000000112','fixture_member','Member fixture');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3200000-0000-4000-8000-000000000113','f3200000-0000-4000-8000-000000000005','f3200000-0000-4000-8000-000000000112','f3200000-0000-4000-8000-000000000007',now()-interval '1 day');
-- Person 3 is registered for the invited event.
INSERT INTO prospects(id,owner_id,person_id,status) VALUES
  ('f3200000-0000-4000-8000-000000000114','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000003','new');
INSERT INTO interest_event_registrations(id,event_id,prospect_id,state) VALUES
  ('f3200000-0000-4000-8000-000000000115','f3200000-0000-4000-8000-000000000111','f3200000-0000-4000-8000-000000000114','registered');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  PERFORM becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000110');
  PERFORM becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111');
END $$;

-- A member joins the members event as a participant; an outsider does not.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_state(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000110') s
      WHERE s.meeting_kind='native' AND s.can_join AND NOT s.can_manage AND NOT s.admission_required
        AND s.admission='none' AND s.participation='participant')<>1 THEN
    RAISE EXCEPTION 'member state mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.authorize_organization_event_meeting_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000110',
      'f3200000-0000-4000-8000-000000000116') j WHERE j.participation='participant')<>1 THEN
    RAISE EXCEPTION 'member join refused';
  END IF;
  -- Without required admission, asking to be let in admits directly.
  IF becomuna_auth.request_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000110')<>'admitted' THEN
    RAISE EXCEPTION 'admission without a waiting room mismatch';
  END IF;
  -- The 0164 path is unchanged: it does not admit members.
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000110',
      'f3200000-0000-4000-8000-000000000117');
    RAISE EXCEPTION '0164 join admitted a member';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.organization_event_meeting_state(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000111');
    RAISE EXCEPTION 'member read an invited event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_organization_event_meeting_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000110',
      'f3200000-0000-4000-8000-000000000118');
    RAISE EXCEPTION 'outsider joined a members event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- The organizer requires admission on the invited event. The registered
-- person waits, is admitted as a speaker, joins as a presenter, and is
-- removed: their connection is revoked and they cannot rejoin.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF becomuna_auth.set_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',true) IS NOT TRUE
    OR becomuna_auth.set_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',true) IS NOT TRUE THEN
    RAISE EXCEPTION 'admission setting mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.decide_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000005','admitted',false);
    RAISE EXCEPTION 'organizer admitted a stranger';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.decide_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000003','denied',true);
    RAISE EXCEPTION 'denied presenter accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_organization_event_meeting_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000119');
    RAISE EXCEPTION 'unadmitted registrant joined';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF becomuna_auth.request_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111')<>'waiting'
    OR becomuna_auth.request_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111')<>'waiting' THEN
    RAISE EXCEPTION 'waiting request mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_state(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111') s
      WHERE NOT s.can_join AND s.admission_required AND s.admission='waiting')<>1 THEN
    RAISE EXCEPTION 'waiting state mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.organization_event_meeting_participants(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111');
    RAISE EXCEPTION 'attendee read the participant list';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_participants(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111') p
      WHERE p.person_id='f3200000-0000-4000-8000-000000000003' AND p.admission='waiting'
        AND p.registration_id='f3200000-0000-4000-8000-000000000115' AND p.registration_state='registered'
        AND p.display_name='Resource Owner' AND NOT p.connected AND p.connected_seconds=0)<>1 THEN
    RAISE EXCEPTION 'waiting participant row mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.decide_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000003','admitted',true) d
      WHERE d.state='admitted' AND d.presenter AND d.revoked_connections=0)<>1 THEN
    RAISE EXCEPTION 'speaker admission mismatch';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.authorize_organization_event_meeting_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000120') j WHERE j.participation='presenter')<>1 THEN
    RAISE EXCEPTION 'speaker join mismatch';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_participant_target(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000003') t WHERE t.provider_identity ~ '^bc-participant-')<>1 THEN
    RAISE EXCEPTION 'mute target mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.decide_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000003','removed',false) d
      WHERE d.state='removed' AND NOT d.presenter AND d.revoked_connections=1)<>1 THEN
    RAISE EXCEPTION 'removal mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.decide_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000004','removed',false);
    RAISE EXCEPTION 'organizer removed themselves';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- Attendance is the organizer's to record; a cancelled one stays cancelled.
  IF becomuna_auth.record_organization_event_attendance(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000115','attended')<>'attended'
    OR becomuna_auth.record_organization_event_attendance(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000115','attended')<>'attended' THEN
    RAISE EXCEPTION 'attendance mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.record_organization_event_attendance(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000110',
      'f3200000-0000-4000-8000-000000000115','no_show');
    RAISE EXCEPTION 'attendance recorded on another event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_organization_event_meeting_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000121');
    RAISE EXCEPTION 'removed person rejoined';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF becomuna_auth.request_organization_event_meeting_admission(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111')<>'removed' THEN
    RAISE EXCEPTION 'removed person waited again';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  -- Turning admission off admits nobody who was removed.
  PERFORM becomuna_auth.set_organization_event_meeting_admission(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000111',false);
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_organization_event_meeting_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000111',
      'f3200000-0000-4000-8000-000000000122');
    RAISE EXCEPTION 'removed person rejoined without admission';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT state FROM interest_event_registrations WHERE id='f3200000-0000-4000-8000-000000000115')<>'attended'
    OR (SELECT count(*) FROM audit_events WHERE action='meeting.native.admission.decided'
      AND object_id='f3200000-0000-4000-8000-000000000111')<>2
    OR (SELECT count(*) FROM audit_events WHERE action='meeting.native.admission.configured'
      AND object_id='f3200000-0000-4000-8000-000000000111')<>2
    OR (SELECT count(*) FROM audit_events WHERE action='event.registration.attendance_recorded'
      AND object_id='f3200000-0000-4000-8000-000000000115')<>1
    OR EXISTS (SELECT 1 FROM native_meeting_connections
      WHERE actor_person_id='f3200000-0000-4000-8000-000000000003' AND request_id='f3200000-0000-4000-8000-000000000120'
        AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'organization event meeting participation evidence mismatch';
  END IF;
END $$;
UPDATE role_assignments SET revoked_at=now() WHERE id='f3200000-0000-4000-8000-000000000113';
SELECT 'Organization event meeting participation scenario passed (rolls back with owning scenario)' AS evidence;
