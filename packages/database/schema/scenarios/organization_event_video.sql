-- Organization event video (migration 0164). Included inside the
-- resource-grant scenario transaction after native_meeting_join.sql, reusing
-- its people, Local consumer organization (whose hosted account is active
-- again at that point), operation, calendar and auth sessions. Person 4
-- manages the organization and so organizes its events; person 5 is invited
-- later; person 3 belongs to another organization and registers later.
-- Everything rolls back.

DO $$
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.resolve_organization_event_meeting_eligibility(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.organization_event_media_scope(uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.lock_organization_event_media(uuid,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.authorize_native_organization_event_media_join(uuid,text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'organization event video privileges mismatch';
  END IF;
END $$;

-- A draft event in progress, one starting in ten minutes and one in an hour.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3200000-0000-4000-8000-000000000090','f3200000-0000-4000-8000-000000000016','Community night','community_event',now()-interval '5 minutes',now()+interval '1 hour','scheduled'),
  ('f3200000-0000-4000-8000-000000000091','f3200000-0000-4000-8000-000000000016','Open house','community_event',now()+interval '10 minutes',now()+interval '2 hours','scheduled'),
  ('f3200000-0000-4000-8000-000000000092','f3200000-0000-4000-8000-000000000016','Evening forum','community_event',now()+interval '1 hour',now()+interval '2 hours','scheduled');
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,organizer_person_id,revision) VALUES
  ('f3200000-0000-4000-8000-000000000090','f3200000-0000-4000-8000-000000000090','Community night','community','invited','draft','f3200000-0000-4000-8000-000000000004',1),
  ('f3200000-0000-4000-8000-000000000091','f3200000-0000-4000-8000-000000000091','Open house','community','invited','published','f3200000-0000-4000-8000-000000000004',1),
  ('f3200000-0000-4000-8000-000000000092','f3200000-0000-4000-8000-000000000092','Evening forum','community','invited','published','f3200000-0000-4000-8000-000000000004',1);
CREATE TEMP TABLE event_video_fixture(association_id uuid) ON COMMIT DROP;
GRANT ALL ON event_video_fixture TO PUBLIC;

SET LOCAL ROLE becomuna_app;
-- Nobody outside the event sees or changes its video; a Class Session is not
-- an organization event.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090');
    RAISE EXCEPTION 'uninvited person read event video';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.provision_organization_event_native_meeting(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090');
    RAISE EXCEPTION 'uninvited person added event video';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE v_first uuid; v_join record; v_replay record;
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000018');
    RAISE EXCEPTION 'class session read as an organization event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090') x
      WHERE x.organization_id='f3200000-0000-4000-8000-000000000002' AND x.meeting_kind='none'
        AND NOT x.can_join AND x.can_manage AND x.native_available)<>1 THEN
    RAISE EXCEPTION 'organizer status before provisioning mismatch';
  END IF;
  -- The organizer prepares video on the draft and joins as presenter.
  v_first := becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090');
  IF v_first IS NULL OR becomuna_auth.provision_organization_event_native_meeting(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090')
      IS DISTINCT FROM v_first THEN
    RAISE EXCEPTION 'event video provisioning is not idempotent';
  END IF;
  INSERT INTO event_video_fixture VALUES (v_first);
  SELECT * INTO STRICT v_join FROM becomuna_auth.authorize_native_organization_event_media_join(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090',
    'f3200000-0000-4000-8000-000000000096');
  SELECT * INTO STRICT v_replay FROM becomuna_auth.authorize_native_organization_event_media_join(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090',
    'f3200000-0000-4000-8000-000000000096');
  IF v_join.participation<>'presenter' OR v_join.owner_organization_id<>'f3200000-0000-4000-8000-000000000002'
    OR v_join.provider_room_name !~ '^bc-room-[0-9a-f]{64}$'
    OR v_replay.connection_id IS DISTINCT FROM v_join.connection_id
    OR v_replay.room_instance_id IS DISTINCT FROM v_join.room_instance_id THEN
    RAISE EXCEPTION 'organizer join or replay mismatch';
  END IF;
  -- The same request id from another login may not take over the connection.
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000036','wrong-digest','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000096');
    RAISE EXCEPTION 'join accepted with a wrong session digest';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Video can be prepared before the event; joining opens 15 minutes early.
  PERFORM becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000091');
  PERFORM becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000092');
  IF (SELECT count(*) FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000091',
      'f3200000-0000-4000-8000-000000000097'))<>1 THEN
    RAISE EXCEPTION 'join refused inside the early window';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000092',
      'f3200000-0000-4000-8000-000000000098');
    RAISE EXCEPTION 'join accepted an hour before the event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000092') x
      WHERE x.meeting_kind='native' AND NOT x.can_join AND x.can_manage)<>1 THEN
    RAISE EXCEPTION 'status before the join window mismatch';
  END IF;
END $$;
RESET ROLE;

-- Person 5 is invited to the draft: a draft admits only organizers.
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('f3200000-0000-4000-8000-000000000095','f3200000-0000-4000-8000-000000000090',
   'f3200000-0000-4000-8000-000000000005','invitee','invited',NULL);
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000099');
    RAISE EXCEPTION 'invitee joined a draft event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
UPDATE interest_events SET publication_state='published',revision=revision+1
  WHERE id='f3200000-0000-4000-8000-000000000090';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090') x
      WHERE x.meeting_kind='native' AND x.can_join AND NOT x.can_manage)<>1 THEN
    RAISE EXCEPTION 'invitee status mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000099') x WHERE x.participation='participant')<>1 THEN
    RAISE EXCEPTION 'invitee did not join as participant';
  END IF;
  BEGIN
    PERFORM becomuna_auth.detach_organization_event_native_meeting(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090');
    RAISE EXCEPTION 'invitee removed event video';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
-- A declined invitation ends the right to join.
UPDATE calendar_participants SET response_state='declined',responded_at=now()
  WHERE id='f3200000-0000-4000-8000-000000000095';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000100');
    RAISE EXCEPTION 'declined invitee joined';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
-- Person 3, of another organization, is refused until registered.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000101');
    RAISE EXCEPTION 'unregistered person joined';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
INSERT INTO prospects(id,owner_id,person_id,status) VALUES
  ('f3200000-0000-4000-8000-000000000093','f3200000-0000-4000-8000-000000000002',
   'f3200000-0000-4000-8000-000000000003','qualified');
INSERT INTO interest_event_registrations(id,event_id,prospect_id,state) VALUES
  ('f3200000-0000-4000-8000-000000000094','f3200000-0000-4000-8000-000000000090',
   'f3200000-0000-4000-8000-000000000093','registered');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000101') x WHERE x.participation='participant')<>1 THEN
    RAISE EXCEPTION 'registered person did not join as participant';
  END IF;
END $$;
-- Removing the video closes the room and revokes every connection; adding it
-- again opens a new room for the same meeting resource.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE v_detached uuid; v_again uuid;
BEGIN
  v_detached := becomuna_auth.detach_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090');
  IF v_detached IS DISTINCT FROM (SELECT association_id FROM event_video_fixture) THEN
    RAISE EXCEPTION 'detach returned another association';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090') x
      WHERE x.meeting_kind='none' AND NOT x.can_join AND x.can_manage)<>1 THEN
    RAISE EXCEPTION 'status after detach mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000096');
    RAISE EXCEPTION 'detached video renewed a connection';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_again := becomuna_auth.provision_organization_event_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090');
  IF v_again IS NULL OR v_again=v_detached THEN
    RAISE EXCEPTION 'detached association was reused';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.external_resources
      WHERE external_key='event:f3200000-0000-4000-8000-000000000090' AND provider='native')<>1
    OR EXISTS(SELECT 1 FROM public.native_meeting_connections c
      JOIN public.native_meeting_room_instances r ON r.id=c.room_instance_id
      WHERE r.association_id=(SELECT association_id FROM event_video_fixture)
        AND (c.revoked_at IS NULL OR r.closed_at IS NULL))
    OR (SELECT count(*) FROM public.audit_events
      WHERE action='meeting.native.join.authorized' AND object_type='calendar_event'
        AND object_id='f3200000-0000-4000-8000-000000000090')<>3 THEN
    RAISE EXCEPTION 'event video evidence mismatch';
  END IF;
END $$;
-- A cancelled event admits no one and cannot be given video.
UPDATE calendar_events SET state='cancelled' WHERE id='f3200000-0000-4000-8000-000000000090';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_organization_event_media_join(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090',
      'f3200000-0000-4000-8000-000000000102');
    RAISE EXCEPTION 'cancelled event admitted a join';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.organization_event_meeting_status(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000090') x
      WHERE NOT x.can_join AND NOT x.can_manage)<>1 THEN
    RAISE EXCEPTION 'cancelled event status mismatch';
  END IF;
END $$;
RESET ROLE;
SELECT 'Organization event video scenario passed (rolls back with owning scenario)' AS evidence;
