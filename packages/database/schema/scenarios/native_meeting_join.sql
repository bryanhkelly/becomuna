-- Native media (migration 0132). Included inside the resource-grant scenario
-- transaction, after its assertions, reusing its people, organizations,
-- calendar, Class, enrollment and auth sessions. Everything rolls back.

DO $$
BEGIN
  IF becomuna_auth.native_media_room_name(
    '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002')
    <> 'bc-room-2b5ca21ab84f03796b3e166ff7eb1c1337d32bed7b3daea6e66832f21e4bb497'
    OR becomuna_auth.native_media_participant_identity(
      '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004')
    <> 'bc-participant-66b10ee832884325130488d8ce667e59deaac41f27a1b4c0986a8ab2698cc296' THEN
    RAISE EXCEPTION 'native identities differ from adapter';
  END IF;
  IF has_table_privilege('becomuna_app','public.native_meeting_room_instances','SELECT')
    OR has_table_privilege('becomuna_app','public.native_meeting_connections','INSERT')
    OR has_function_privilege('becomuna_app','becomuna_auth.resolve_class_session_meeting_eligibility(uuid,text,uuid,uuid,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'native storage or private resolver exposed';
  END IF;
END $$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,'f3200000-0000-4000-8000-000000000075');
    RAISE EXCEPTION 'external meeting accepted as native room';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

-- External link associations have no detach command yet; detach as owner.
UPDATE public.event_virtual_meetings SET detached_at=clock_timestamp()
  WHERE id='f3200000-0000-4000-8000-000000000024';
-- Reattach the existing external resource under a new canonical grant to
-- prove the refactored link-only wrapper still succeeds but cannot mint native
-- connections, even when the external grant is active.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
SELECT becomuna_auth.issue_external_resource_grant(
  'f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001',
  'f3200000-0000-4000-8000-000000000020','f3200000-0000-4000-8000-000000000078',
  'f3200000-0000-4000-8000-000000000002','meeting',now(),NULL);
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
SELECT becomuna_auth.attach_event_virtual_meeting(
  'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002',
  'f3200000-0000-4000-8000-000000000018','f3200000-0000-4000-8000-000000000022','f3200000-0000-4000-8000-000000000021',
  'f3200000-0000-4000-8000-000000000079','f3200000-0000-4000-8000-000000000078');
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.authorize_class_session_meeting_launch(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL) x
    WHERE x.association_id='f3200000-0000-4000-8000-000000000079' AND x.provider='zoom'
      AND x.access_envelope='v1.'||repeat('c',64))<>1 THEN
    RAISE EXCEPTION 'refactored external link launch failed';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,'f3200000-0000-4000-8000-000000000075');
    RAISE EXCEPTION 'authorized external link accepted as native room';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- The learner sees the external meeting it may join, but cannot manage it.
  IF (SELECT count(*) FROM becomuna_auth.class_session_meeting_status(
    'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL) x
    WHERE x.meeting_kind='external' AND x.can_join AND NOT x.can_manage AND NOT x.native_available)<>1 THEN
    RAISE EXCEPTION 'learner external meeting status mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.activate_native_media_connection(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000074');
    RAISE EXCEPTION 'learner activated the organization media account';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- The organization manager activates the hosted native media account.
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF becomuna_auth.activate_native_media_connection(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000074')
    IS DISTINCT FROM 'f3200000-0000-4000-8000-000000000074'::uuid
    OR becomuna_auth.activate_native_media_connection(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000074')
    IS DISTINCT FROM 'f3200000-0000-4000-8000-000000000074'::uuid THEN
    RAISE EXCEPTION 'native media activation is not idempotent';
  END IF;
  BEGIN
    PERFORM becomuna_auth.activate_native_media_connection(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000080');
    RAISE EXCEPTION 'second native media account accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.read_native_media_connection(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002') x
      WHERE x.state='active')<>1 THEN
    RAISE EXCEPTION 'native media account readback mismatch';
  END IF;
  -- An organization manager without a Class assignment does not manage
  -- the Class Session's meeting.
  BEGIN
    PERFORM becomuna_auth.provision_class_session_native_meeting(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
    RAISE EXCEPTION 'unassigned manager provisioned native video';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
  ('f3200000-0000-4000-8000-000000000081','f3200000-0000-4000-8000-000000000056',
   'f3200000-0000-4000-8000-000000000004','teacher',now()-interval '1 day');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  -- The assigned teacher cannot replace another current meeting.
  BEGIN
    PERFORM becomuna_auth.provision_class_session_native_meeting(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
    RAISE EXCEPTION 'native video replaced an attached external meeting';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
RESET ROLE;
-- External link associations have no detach command yet; detach as owner.
UPDATE public.event_virtual_meetings SET detached_at=clock_timestamp()
  WHERE id='f3200000-0000-4000-8000-000000000079';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
CREATE TEMP TABLE native_fixture(association_id uuid) ON COMMIT DROP;
GRANT ALL ON native_fixture TO PUBLIC;
DO $$
DECLARE v_first uuid; v_again uuid;
BEGIN
  v_first := becomuna_auth.provision_class_session_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
  v_again := becomuna_auth.provision_class_session_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
  IF v_first IS NULL OR v_first IS DISTINCT FROM v_again THEN
    RAISE EXCEPTION 'native video provisioning is not idempotent';
  END IF;
  INSERT INTO native_fixture VALUES (v_first);
  IF (SELECT count(*) FROM becomuna_auth.class_session_meeting_status(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL) x
    WHERE x.meeting_kind='native' AND x.can_join AND x.can_manage AND x.native_available)<>1 THEN
    RAISE EXCEPTION 'teacher native meeting status mismatch';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.event_virtual_meetings a
      JOIN public.external_resources r ON r.id=a.resource_id
      JOIN public.external_resource_versions v ON v.id=a.resource_version_id
      JOIN native_fixture f ON f.association_id=a.id
      WHERE a.event_id='f3200000-0000-4000-8000-000000000018' AND a.detached_at IS NULL
        AND r.provider='native' AND r.connection_id='f3200000-0000-4000-8000-000000000074'
        AND v.canonical_url LIKE 'https://native-media.invalid/meetings/%')<>1
    OR (SELECT count(*) FROM public.audit_events WHERE action='meeting.native.provisioned'
      AND object_id='f3200000-0000-4000-8000-000000000060')<>1
    OR (SELECT count(*) FROM public.audit_events WHERE action='meeting.native.account.activated'
      AND object_id='f3200000-0000-4000-8000-000000000074')<>1 THEN
    RAISE EXCEPTION 'native provisioning evidence mismatch';
  END IF;
END $$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
DECLARE
  first_join record;
  retry_join record;
  other_join record;
  v_session uuid:='f3200000-0000-4000-8000-000000000040';
  v_occurrence uuid:='f3200000-0000-4000-8000-000000000060';
  v_owner uuid:='f3200000-0000-4000-8000-000000000002';
  v_operation uuid:='f3200000-0000-4000-8000-000000000014';
  v_request uuid:='f3200000-0000-4000-8000-000000000075';
BEGIN
  SELECT * INTO STRICT first_join FROM becomuna_auth.authorize_native_class_session_media_join(
    v_session,'fixture-resource-5',v_occurrence,v_owner,v_operation,NULL,v_request);
  SELECT * INTO STRICT retry_join FROM becomuna_auth.authorize_native_class_session_media_join(
    v_session,'fixture-resource-5',v_occurrence,v_owner,v_operation,NULL,v_request);
  SELECT * INTO STRICT other_join FROM becomuna_auth.authorize_native_class_session_media_join(
    v_session,'fixture-resource-5',v_occurrence,v_owner,v_operation,NULL,'f3200000-0000-4000-8000-000000000076');
  IF first_join.owner_organization_id IS DISTINCT FROM v_owner
    OR first_join.actor_person_id IS DISTINCT FROM 'f3200000-0000-4000-8000-000000000005'::uuid
    OR first_join.provider_connection_id IS DISTINCT FROM 'f3200000-0000-4000-8000-000000000074'::uuid
    OR first_join.participation IS DISTINCT FROM 'participant'
    OR first_join.connection_id IS DISTINCT FROM retry_join.connection_id
    OR first_join.provider_identity IS DISTINCT FROM retry_join.provider_identity
    OR first_join.room_instance_id IS DISTINCT FROM other_join.room_instance_id
    OR first_join.connection_id=other_join.connection_id
    OR first_join.provider_identity=other_join.provider_identity THEN
    RAISE EXCEPTION 'native room, actor, role or retry identity mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
      v_session,'fixture-resource-5',v_occurrence,'f3200000-0000-4000-8000-000000000001',
      'f3200000-0000-4000-8000-000000000013',NULL,v_request);
    RAISE EXCEPTION 'wrong organization or operation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
      v_session,'wrong-digest',v_occurrence,v_owner,v_operation,NULL,v_request);
    RAISE EXCEPTION 'wrong authentication digest accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_class_session_meeting_launch(
      v_session,'fixture-resource-5',v_occurrence,v_owner,v_operation,NULL);
    RAISE EXCEPTION 'native resource leaked through external launch';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM public.native_meeting_connections;
    RAISE EXCEPTION 'participant storage directly accessible';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.native_meeting_room_instances WHERE association_id=(SELECT association_id FROM native_fixture))<>1
    OR (SELECT count(*) FROM public.native_meeting_connections c
      JOIN public.native_meeting_room_instances r ON r.id=c.room_instance_id
      WHERE r.association_id=(SELECT association_id FROM native_fixture)
        AND c.actor_person_id='f3200000-0000-4000-8000-000000000005'
        AND c.auth_session_id='f3200000-0000-4000-8000-000000000040')<>2
    OR (SELECT count(*) FROM public.audit_events
      WHERE action='meeting.native.join.authorized' AND object_id='f3200000-0000-4000-8000-000000000060')<>2 THEN
    RAISE EXCEPTION 'native authorization evidence or idempotency mismatch';
  END IF;
END $$;
\ir native_media_observations.sql
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
SELECT becomuna_auth.revoke_native_media_connection(
  'f3200000-0000-4000-8000-000000000036','fixture-resource-4',
  'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000074');
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
      'f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,'f3200000-0000-4000-8000-000000000075');
    RAISE EXCEPTION 'revoked provider account allowed credential renewal';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.native_meeting_room_instances WHERE closed_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.native_meeting_connections WHERE revoked_at IS NULL) THEN
    RAISE EXCEPTION 'account revocation left a room open or a connection renewable';
  END IF;
END $$;
-- Reactivation reuses the account; provisioning replaces the closed room's
-- association so a new room can be joined; detachment closes it again.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
DECLARE v_new uuid; v_detached uuid;
BEGIN
  PERFORM becomuna_auth.activate_native_media_connection(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000074');
  v_new := becomuna_auth.provision_class_session_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
  IF v_new IS NULL OR v_new=(SELECT association_id FROM native_fixture) THEN
    RAISE EXCEPTION 'closed room association was reused';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.authorize_native_class_session_media_join(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,
      'f3200000-0000-4000-8000-000000000082') x WHERE x.participation='presenter')<>1 THEN
    RAISE EXCEPTION 'assigned teacher did not join as presenter';
  END IF;
  v_detached := becomuna_auth.detach_class_session_native_meeting(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
  IF v_detached IS DISTINCT FROM v_new THEN
    RAISE EXCEPTION 'detach returned another association';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.class_session_meeting_status(
    'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
    'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL) x
    WHERE x.meeting_kind='none' AND NOT x.can_join AND x.can_manage AND x.native_available)<>1 THEN
    RAISE EXCEPTION 'status after detach mismatch';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.native_meeting_room_instances WHERE closed_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.native_meeting_connections WHERE revoked_at IS NULL)
    OR (SELECT count(*) FROM public.audit_events WHERE action='meeting.native.detached')<>1 THEN
    RAISE EXCEPTION 'detachment left a room open';
  END IF;
END $$;
SELECT 'Native media provisioning, authorization and connection scenario passed (rolls back with owning scenario)' AS evidence;
