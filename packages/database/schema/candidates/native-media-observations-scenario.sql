-- Called after canonical native join intents exist and before account
-- revocation. The worker grant is intentionally deferred; owner-only rehearsal
-- proves persistence and app-role denial without fabricating runtime grants.
\ir native-media-observations.sql
DO $$
DECLARE
  v_room public.native_meeting_room_instances%ROWTYPE;
  v_connection public.native_meeting_connections%ROWTYPE;
  v_first record;
  v_retry record;
  v_finish record;
  v_at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances
    WHERE association_id='f3200000-0000-4000-8000-000000000073';
  SELECT * INTO STRICT v_connection FROM public.native_meeting_connections
    WHERE room_instance_id=v_room.id AND request_id='f3200000-0000-4000-8000-000000000075';

  SELECT * INTO STRICT v_first FROM becomuna_auth.record_native_media_observation(
    v_room.owner_id,v_room.provider_connection_id,'EV_observation_join','participant_joined',
    v_at,v_room.provider_room_name,'RM_fixture',v_connection.provider_identity,'PA_fixture',
    repeat('a',64),repeat('b',64));
  SELECT * INTO STRICT v_retry FROM becomuna_auth.record_native_media_observation(
    v_room.owner_id,v_room.provider_connection_id,'EV_observation_join','participant_joined',
    v_at,v_room.provider_room_name,'RM_fixture',v_connection.provider_identity,'PA_fixture',
    repeat('c',64),repeat('b',64));
  IF v_first.replayed OR NOT v_retry.replayed OR v_first.receipt_id<>v_retry.receipt_id
    OR (SELECT payload_digest FROM public.native_media_observations WHERE id=v_first.receipt_id)<>repeat('a',64) THEN
    RAISE EXCEPTION 'Native provider receipt replay mismatch';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.record_native_media_observation(
      v_room.owner_id,v_room.provider_connection_id,'EV_observation_join','participant_joined',
      v_at,v_room.provider_room_name,'RM_fixture',v_connection.provider_identity,'PA_other',
      repeat('a',64),repeat('b',64));
    RAISE EXCEPTION 'Changed signed observation accepted as replay';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.record_native_media_observation(
      'f3200000-0000-4000-8000-000000000001',v_room.provider_connection_id,
      'EV_wrong_owner','participant_joined',v_at,v_room.provider_room_name,'RM_fixture',
      v_connection.provider_identity,'PA_fixture',repeat('a',64),repeat('b',64));
    RAISE EXCEPTION 'Other owner accepted';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.record_native_media_observation(
      v_room.owner_id,v_room.provider_connection_id,'EV_unknown_actor','participant_joined',
      v_at,v_room.provider_room_name,'RM_fixture','bc-participant-'||repeat('a',64),
      'PA_fixture',repeat('a',64),repeat('b',64));
    RAISE EXCEPTION 'Unknown participant accepted';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  SELECT * INTO STRICT v_finish FROM becomuna_auth.record_native_media_observation(
    v_room.owner_id,v_room.provider_connection_id,'EV_room_finished','room_finished',
    v_at,v_room.provider_room_name,'RM_fixture',NULL,NULL,repeat('a',64),repeat('d',64));
  IF v_finish.replayed
    OR (SELECT count(*) FROM public.native_media_observations WHERE room_instance_id=v_room.id)<>2
    OR (SELECT closed_at FROM public.native_meeting_room_instances WHERE id=v_room.id) IS NOT NULL
    OR (SELECT revoked_at FROM public.native_meeting_connections WHERE id=v_connection.id) IS NOT NULL THEN
    RAISE EXCEPTION 'Provider evidence changed business authorization or was not recorded';
  END IF;
  IF has_table_privilege('becomuna_app','public.native_media_observations','SELECT')
    OR has_table_privilege('becomuna_app','public.native_media_observations','INSERT')
    OR has_function_privilege('becomuna_app',
      'becomuna_auth.record_native_media_observation(uuid,uuid,text,text,timestamptz,text,text,text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Application role can forge provider evidence';
  END IF;
END $$;
-- The role-install seam is rollback-only when running the candidate.
\ir native-media-worker-authority.sql
DO $$
DECLARE v_room public.native_meeting_room_instances%ROWTYPE;
  v_connection public.native_meeting_connections%ROWTYPE;
  v_received record;
BEGIN
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances
    WHERE association_id='f3200000-0000-4000-8000-000000000073';
  SELECT * INTO STRICT v_connection FROM public.native_meeting_connections
    WHERE room_instance_id=v_room.id AND request_id='f3200000-0000-4000-8000-000000000075';
  SET LOCAL ROLE becomuna_realtime_worker;
  IF has_table_privilege(current_user,'public.native_media_observations','SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege(current_user,'public.native_meeting_connections','SELECT,INSERT,UPDATE,DELETE')
    OR has_function_privilege(current_user,
      'becomuna_auth.authorize_native_class_session_media_join(uuid,text,uuid,uuid,uuid,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Callback worker can access raw media state or authorize joins';
  END IF;
  SELECT * INTO STRICT v_received FROM becomuna_auth.record_native_media_observation(
    v_room.owner_id,v_room.provider_connection_id,'EV_worker_left','participant_left',
    clock_timestamp(),v_room.provider_room_name,'RM_fixture',v_connection.provider_identity,
    'PA_fixture',repeat('e',64),repeat('f',64));
  IF v_received.replayed THEN RAISE EXCEPTION 'First receipt reported as replay'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.native_media_observations WHERE room_instance_id=v_room.id)<>3 THEN
    RAISE EXCEPTION 'Restricted callback worker did not persist its observation';
  END IF;
END $$;
