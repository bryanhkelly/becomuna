-- Included inside the existing disposable resource-grant scenario transaction,
-- after its registered-schema assertions. Reuse its people, organizations,
-- calendar, Class, enrollment and auth sessions. All candidate DDL rolls back.
\ir native-meeting-room-join.sql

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

-- The canonical provider-account provisioning command and detach command are
-- still pending; these limited owner-only setup operations replace the prior
-- external association without adding a second scenario fixture set.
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
END $$;
RESET ROLE;
UPDATE public.event_virtual_meetings SET detached_at=clock_timestamp()
  WHERE id='f3200000-0000-4000-8000-000000000079';

INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
  VALUES('f3200000-0000-4000-8000-000000000074','f3200000-0000-4000-8000-000000000002',
    'native','synthetic-native-account','synthetic-credential-reference','active','[]',
    'f3200000-0000-4000-8000-000000000004',clock_timestamp());

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
SELECT becomuna_auth.register_external_resource(
  'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002',
  'f3200000-0000-4000-8000-000000000070','f3200000-0000-4000-8000-000000000071',
  'native','meeting','synthetic-native-meeting','https://example.invalid/native-meeting',NULL,'recognized',NULL);
SELECT becomuna_auth.register_virtual_meeting(
  'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002',
  'f3200000-0000-4000-8000-000000000070','f3200000-0000-4000-8000-000000000072');
SELECT becomuna_auth.attach_event_virtual_meeting(
  'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002',
  'f3200000-0000-4000-8000-000000000018','f3200000-0000-4000-8000-000000000072','f3200000-0000-4000-8000-000000000071',
  'f3200000-0000-4000-8000-000000000073');
RESET ROLE;
UPDATE public.external_resources SET connection_id='f3200000-0000-4000-8000-000000000074'
  WHERE id='f3200000-0000-4000-8000-000000000070';

SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_native_class_session_media_join(
      'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060',
      'f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL,'f3200000-0000-4000-8000-000000000075');
    RAISE EXCEPTION 'unassigned organization manager joined a class room';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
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
  IF (SELECT count(*) FROM public.native_meeting_room_instances WHERE association_id='f3200000-0000-4000-8000-000000000073')<>1
    OR (SELECT count(*) FROM public.native_meeting_connections c
      JOIN public.native_meeting_room_instances r ON r.id=c.room_instance_id
      WHERE r.association_id='f3200000-0000-4000-8000-000000000073'
        AND c.actor_person_id='f3200000-0000-4000-8000-000000000005'
        AND c.auth_session_id='f3200000-0000-4000-8000-000000000040')<>2
    OR (SELECT count(*) FROM public.audit_events
      WHERE action='meeting.native.join.authorized' AND object_id='f3200000-0000-4000-8000-000000000060')<>2 THEN
    RAISE EXCEPTION 'native authorization evidence or idempotency mismatch';
  END IF;
END $$;
\ir native-media-observations-scenario.sql
UPDATE public.provider_connections SET state='revoked',revoked_at=clock_timestamp()
  WHERE id='f3200000-0000-4000-8000-000000000074';
SET LOCAL ROLE becomuna_app;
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
SELECT 'Native media authorization and connection candidate passed (rolls back with owning scenario)' AS evidence;
