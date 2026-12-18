-- 0132-native-livekit-media (WS-REALTIME, #212).
-- Native media persistence for Class Session meetings: one room per current
-- meeting association, server-authorized participant connection intents,
-- signed provider observations and the restricted callback worker role.
-- Provider names are opaque correlation keys. Join credentials are never
-- stored, and a provider join or room finish is not attendance or a Class
-- Session finish. Promoted from the reviewed candidates of PRs #213 and #215.

CREATE TABLE public.native_meeting_room_instances (
  id uuid PRIMARY KEY,
  association_id uuid NOT NULL UNIQUE REFERENCES public.event_virtual_meetings(id),
  owner_id uuid NOT NULL REFERENCES public.organizations(id),
  provider_connection_id uuid NOT NULL,
  provider text NOT NULL DEFAULT 'native' CHECK (provider='native'),
  provider_room_name text NOT NULL UNIQUE CHECK (provider_room_name ~ '^bc-room-[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz CHECK (closed_at IS NULL OR closed_at>=created_at),
  FOREIGN KEY (provider_connection_id,owner_id,provider) REFERENCES public.provider_connections(id,owner_id,provider)
);
COMMENT ON TABLE public.native_meeting_room_instances IS 'One native media room per version-pinned calendar association; not a second meeting or Class Session.';
CREATE TABLE public.native_meeting_connections (
  id uuid PRIMARY KEY,
  room_instance_id uuid NOT NULL REFERENCES public.native_meeting_room_instances(id),
  actor_person_id uuid NOT NULL REFERENCES public.persons(id),
  auth_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
  request_id uuid NOT NULL,
  participation text NOT NULL CHECK (participation IN ('viewer','participant','presenter')),
  provider_identity text NOT NULL UNIQUE CHECK (provider_identity ~ '^bc-participant-[0-9a-f]{64}$'),
  authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz CHECK (revoked_at IS NULL OR revoked_at>=authorized_at),
  UNIQUE (room_instance_id,actor_person_id,request_id)
);
COMMENT ON TABLE public.native_meeting_connections IS 'Server-authorized participant connection intent; provider observations and attendance are separate.';
CREATE INDEX native_meeting_connections_session_idx ON public.native_meeting_connections(auth_session_id);
CREATE INDEX native_meeting_rooms_provider_idx ON public.native_meeting_room_instances(provider_connection_id);
REVOKE ALL ON TABLE public.native_meeting_room_instances,public.native_meeting_connections FROM PUBLIC,becomuna_app;

-- Exactly match the established adapter's canonical lower-case UUID JSON tuple.
CREATE FUNCTION becomuna_auth.native_media_room_name(p_owner uuid,p_room uuid)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=public,pg_temp AS $$
  SELECT 'bc-room-'||encode(sha256(convert_to(format('["%s","%s"]',p_owner,p_room),'UTF8')),'hex');
$$;
CREATE FUNCTION becomuna_auth.native_media_participant_identity(p_owner uuid,p_room uuid,p_actor uuid,p_connection uuid)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=public,pg_temp AS $$
  SELECT 'bc-participant-'||encode(sha256(convert_to(format('["%s","%s","%s","%s"]',p_owner,p_room,p_actor,p_connection),'UTF8')),'hex');
$$;
REVOKE ALL ON FUNCTION becomuna_auth.native_media_room_name(uuid,uuid),becomuna_auth.native_media_participant_identity(uuid,uuid,uuid,uuid)
  FROM PUBLIC,becomuna_app;

-- Shared existing eligibility for both native and link-only launch.
CREATE FUNCTION becomuna_auth.resolve_class_session_meeting_eligibility(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid,p_kind text
) RETURNS TABLE(association_id uuid,meeting_id uuid,resource_id uuid,
  version_id uuid,owner_id uuid,provider text,canonical_url text,access_envelope text,
  connection_id uuid,actor_id uuid,participation text,consumer_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_scope record;
  v_session record;
  v_launch record;
  v_is_learner boolean;
  v_is_staff boolean;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('external','native') THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_occurrence);
  IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
    OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
    OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT s.id,s.class_id,s.event_id,s.delivery_mode,d.id AS deployment_id
    INTO v_session
    FROM public.class_sessions s
    JOIN public.classes c ON c.id=s.class_id
    JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations o ON o.id=d.operation_id
    JOIN public.organizations org ON org.id=o.operator_id
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.calendars cal ON cal.id=e.calendar_id AND cal.operation_id=o.id
    WHERE s.id=p_occurrence AND s.state IN ('scheduled','in_progress')
      AND s.delivery_mode IN ('online_live','blended','facilitated')
      AND e.state='scheduled' AND e.starts_at<=v_now AND e.ends_at>v_now
      AND c.state='active' AND (c.ends_at IS NULL OR c.ends_at>v_now)
      AND d.state='active' AND (d.ends_at IS NULL OR d.ends_at>v_now)
      AND o.status='active' AND org.status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  -- Only active enrolled learners and assigned instructional staff may launch.
  -- Facilitated delivery uses the local staff-controlled shared launch.
  v_is_learner := v_session.delivery_mode IN ('online_live','blended') AND EXISTS(
    SELECT 1 FROM public.class_enrollments ce JOIN public.enrollments en ON en.id=ce.enrollment_id
    WHERE ce.class_id=v_session.class_id AND ce.person_id=v_actor
      AND ce.state='active' AND ce.starts_at<=v_now AND (ce.ends_at IS NULL OR ce.ends_at>v_now)
      AND en.state='active' AND en.starts_at<=v_now AND (en.ends_at IS NULL OR en.ends_at>v_now)
  );
  v_is_staff := EXISTS(
    SELECT 1 FROM public.session_staff ss
    WHERE ss.session_id=p_occurrence AND ss.person_id=v_actor
      AND ss.role IN ('teacher','instructor','facilitator')
  ) AND becomuna_auth.has_role_permission(v_scope.operation_id,v_session.deployment_id,v_session.class_id,'manage_delivery');
  IF NOT v_is_staff AND v_session.delivery_mode IN ('online_live','blended') THEN
    v_is_staff := EXISTS(
      SELECT 1 FROM public.class_staff_assignments a
      WHERE a.class_id=v_session.class_id AND a.person_id=v_actor
        AND a.role IN ('teacher','instructor','facilitator')
        AND a.valid_from<=v_now AND (a.valid_to IS NULL OR a.valid_to>v_now)
    );
  END IF;
  IF NOT COALESCE(v_is_learner,false) AND NOT COALESCE(v_is_staff,false) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  IF v_session.delivery_mode='facilitated' THEN
    PERFORM becomuna_auth.require_session_staff(p_occurrence,v_actor);
  END IF;
  SELECT a.id AS association_id,m.id AS meeting_id,r.id AS resource_id,
    v.id AS version_id,r.owner_id,r.provider,v.canonical_url,v.access_envelope,r.connection_id
    INTO v_launch
    FROM public.event_virtual_meetings a
    JOIN public.virtual_meetings m ON m.id=a.meeting_id AND m.resource_id=a.resource_id
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.organizations own ON own.id=r.owner_id
    JOIN public.external_resource_versions v ON v.id=a.resource_version_id AND v.resource_id=r.id
    LEFT JOIN public.external_resource_grants g ON g.id=a.grant_id
      AND g.resource_id=r.id AND g.grantee_id=a.consumer_id
    WHERE a.event_id=v_session.event_id AND a.consumer_id=v_scope.organization_id
      AND a.detached_at IS NULL AND m.state='active' AND r.state='active'
      AND own.status='active' AND r.resource_kind='meeting'
      AND ((p_kind='external' AND r.provider IN ('zoom','teams','google_meet'))
        OR (p_kind='native' AND r.provider='native' AND EXISTS (
          SELECT 1 FROM public.provider_connections pc
          WHERE pc.id=r.connection_id AND pc.owner_id=r.owner_id
            AND pc.provider='native' AND pc.state='active'
        )))
      AND v.resolution_state IN ('recognized','resolved','restricted')
      AND ((r.owner_id=a.consumer_id AND a.grant_id IS NULL) OR
        (r.owner_id<>a.consumer_id AND g.purpose='meeting' AND g.revoked_at IS NULL
          AND g.valid_from<=v_now AND (g.valid_to IS NULL OR g.valid_to>v_now)));
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT v_launch.association_id,v_launch.meeting_id,v_launch.resource_id,
    v_launch.version_id,v_launch.owner_id,v_launch.provider,v_launch.canonical_url,v_launch.access_envelope,
    v_launch.connection_id,v_actor,
    CASE WHEN COALESCE(v_is_staff,false) THEN 'presenter' ELSE 'participant' END,
    v_scope.organization_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.resolve_class_session_meeting_eligibility(uuid,text,uuid,uuid,uuid,uuid,text)
  FROM PUBLIC, becomuna_app;

-- Preserve existing external link-launch contract, audit and provider allowlist.
CREATE OR REPLACE FUNCTION becomuna_auth.authorize_class_session_meeting_launch(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid
) RETURNS TABLE(association_id uuid,meeting_id uuid,resource_id uuid,
  version_id uuid,owner_id uuid,provider text,canonical_url text,access_envelope text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_launch record;
BEGIN
  SELECT * INTO STRICT v_launch FROM becomuna_auth.resolve_class_session_meeting_eligibility(
    p_session,p_digest,p_occurrence,p_organization,p_operation,p_site,'external');
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_launch.actor_id,p_session,'meeting.launch.authorized','class_session',p_occurrence,clock_timestamp(),
      jsonb_build_object('associationId',v_launch.association_id,'meetingId',v_launch.meeting_id,
        'versionId',v_launch.version_id,'consumerId',v_launch.consumer_id));
  RETURN QUERY SELECT v_launch.association_id,v_launch.meeting_id,v_launch.resource_id,
    v_launch.version_id,v_launch.owner_id,v_launch.provider,v_launch.canonical_url,v_launch.access_envelope;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.authorize_class_session_meeting_launch(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_class_session_meeting_launch(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Only canonical IDs and a retry key enter the command. Eligibility, owner,
-- account, role, room and provider identity are resolved in the database.
-- Replays recheck current eligibility, scope and account state before reusing
-- a connection. Provider revocation/removal remains a separate activation gate.
CREATE FUNCTION becomuna_auth.authorize_native_class_session_media_join(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid,p_request uuid
) RETURNS TABLE(owner_organization_id uuid,room_instance_id uuid,actor_person_id uuid,
  connection_id uuid,provider_connection_id uuid,participation text,
  provider_room_name text,provider_identity text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  target record;
  v_room public.native_meeting_room_instances%ROWTYPE;
  v_connection public.native_meeting_connections%ROWTYPE;
  v_room_id uuid := gen_random_uuid();
  v_connection_id uuid := gen_random_uuid();
BEGIN
  IF p_request IS NULL THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT target FROM becomuna_auth.resolve_class_session_meeting_eligibility(
    p_session,p_digest,p_occurrence,p_organization,p_operation,p_site,'native');

  -- The native resource owns the account; never create an account from input.
  -- A room is unique per existing association rather than per reusable meeting.
  INSERT INTO public.native_meeting_room_instances(id,association_id,owner_id,provider_connection_id,provider_room_name)
    VALUES(v_room_id,target.association_id,target.owner_id,target.connection_id,
      becomuna_auth.native_media_room_name(target.owner_id,v_room_id))
    ON CONFLICT (association_id) DO NOTHING;
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances mr
    WHERE mr.association_id=target.association_id FOR UPDATE;
  -- Eligibility may change while waiting on a competing room creation. Recheck
  -- it after obtaining the room lock, including the actual current association.
  SELECT * INTO STRICT target FROM becomuna_auth.resolve_class_session_meeting_eligibility(
    p_session,p_digest,p_occurrence,p_organization,p_operation,p_site,'native');
  IF v_room.association_id IS DISTINCT FROM target.association_id
    OR v_room.closed_at IS NOT NULL
    OR v_room.owner_id IS DISTINCT FROM target.owner_id
    OR v_room.provider_connection_id IS DISTINCT FROM target.connection_id THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  -- Retry identity is scoped to this authorized actor and room. A caller may
  -- not renew another login's connection or replay a changed participation role.
  SELECT * INTO v_connection FROM public.native_meeting_connections mc
    WHERE mc.room_instance_id=v_room.id AND mc.actor_person_id=target.actor_id AND mc.request_id=p_request;
  IF FOUND THEN
    IF v_connection.auth_session_id IS DISTINCT FROM p_session
      OR v_connection.participation IS DISTINCT FROM target.participation
      OR v_connection.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Meeting connection replay conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO public.native_meeting_connections(id,room_instance_id,actor_person_id,auth_session_id,request_id,participation,provider_identity)
      VALUES(v_connection_id,v_room.id,target.actor_id,p_session,p_request,target.participation,
        becomuna_auth.native_media_participant_identity(target.owner_id,v_room.id,target.actor_id,v_connection_id))
      RETURNING * INTO v_connection;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),target.actor_id,p_session,'meeting.native.join.authorized','class_session',p_occurrence,clock_timestamp(),
        jsonb_build_object('associationId',target.association_id,'meetingId',target.meeting_id,
          'roomInstanceId',v_room.id,'connectionId',v_connection.id,'consumerId',target.consumer_id));
  END IF;
  RETURN QUERY SELECT v_room.owner_id,v_room.id,target.actor_id,v_connection.id,
    v_room.provider_connection_id,v_connection.participation,v_room.provider_room_name,v_connection.provider_identity;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.authorize_native_class_session_media_join(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_native_class_session_media_join(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

CREATE TABLE public.native_media_observations (
  id uuid PRIMARY KEY,
  room_instance_id uuid NOT NULL REFERENCES public.native_meeting_room_instances(id),
  provider_connection_id uuid NOT NULL REFERENCES public.provider_connections(id),
  connection_id uuid REFERENCES public.native_meeting_connections(id),
  provider_event_id text NOT NULL CHECK (provider_event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  event_kind text NOT NULL CHECK (event_kind IN (
    'room_started','room_finished','participant_joined','participant_left','participant_connection_aborted'
  )),
  provider_room_sid text NOT NULL CHECK (provider_room_sid ~ '^[A-Za-z0-9_-]{1,128}$'),
  provider_participant_sid text CHECK (provider_participant_sid ~ '^[A-Za-z0-9_-]{1,128}$'),
  occurred_at timestamptz NOT NULL CHECK (isfinite(occurred_at)),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  signal_hash text NOT NULL CHECK (signal_hash ~ '^[a-f0-9]{64}$'),
  UNIQUE (provider_connection_id,provider_event_id),
  CHECK (
    (event_kind IN ('room_started','room_finished') AND connection_id IS NULL AND provider_participant_sid IS NULL)
    OR (event_kind IN ('participant_joined','participant_left','participant_connection_aborted')
      AND connection_id IS NOT NULL AND provider_participant_sid IS NOT NULL)
  )
);
COMMENT ON TABLE public.native_media_observations IS
  'Append-only authenticated provider evidence. A room finish is not a Class Session finish and a join is not attendance.';
CREATE INDEX native_media_observations_room_idx ON public.native_media_observations(room_instance_id,occurred_at,id);
CREATE INDEX native_media_observations_connection_idx ON public.native_media_observations(connection_id,occurred_at,id);
REVOKE ALL ON TABLE public.native_media_observations FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.record_native_media_observation(
  p_owner uuid,p_provider_connection uuid,p_event_id text,p_event_kind text,
  p_occurred_at timestamptz,p_room_name text,p_room_sid text,
  p_participant_identity text,p_participant_sid text,p_payload_digest text,p_signal_hash text
) RETURNS TABLE(receipt_id uuid,replayed boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_room uuid;
  v_connection uuid;
  v_receipt public.native_media_observations%ROWTYPE;
  v_id uuid := gen_random_uuid();
BEGIN
  -- Scope is supplied only by the trusted authenticated callback worker;
  -- bind it to the original canonical association, including late deliveries
  -- for a closed room or a revoked account. No authorization is extended.
  SELECT mr.id INTO STRICT v_room FROM public.native_meeting_room_instances mr
   WHERE mr.owner_id=p_owner AND mr.provider_connection_id=p_provider_connection
     AND mr.provider_room_name=p_room_name;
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
    v_id,v_room,p_provider_connection,v_connection,p_event_id,
    p_event_kind,p_room_sid,p_participant_sid,p_occurred_at,p_payload_digest,p_signal_hash
  ) ON CONFLICT (provider_connection_id,provider_event_id) DO NOTHING
  RETURNING * INTO v_receipt;
  IF FOUND THEN
    RETURN QUERY SELECT v_receipt.id,false;
    RETURN;
  END IF;
  SELECT * INTO STRICT v_receipt FROM public.native_media_observations mo
   WHERE mo.provider_connection_id=p_provider_connection AND mo.provider_event_id=p_event_id;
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
REVOKE ALL ON FUNCTION becomuna_auth.record_native_media_observation(
 uuid,uuid,text,text,timestamptz,text,text,text,text,text,text
) FROM PUBLIC,becomuna_app;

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

-- Canonical provisioning. The hosted LiveKit project is bound to one
-- organization and provider connection id in the API's secret configuration;
-- the database records only the account reference, never a credential.
CREATE FUNCTION becomuna_auth.activate_native_media_connection(
  p_session uuid,p_digest text,p_owner uuid,p_connection uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_existing public.provider_connections%ROWTYPE;
BEGIN
  IF p_connection IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization')
    OR NOT EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_owner AND o.status='active') THEN
    RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_existing FROM public.provider_connections pc
    WHERE pc.owner_id=p_owner AND pc.provider='native' AND pc.account_key='livekit-hosted'
    FOR UPDATE;
  IF FOUND THEN
    IF v_existing.id IS DISTINCT FROM p_connection THEN
      RAISE EXCEPTION 'Native media account conflict' USING ERRCODE='23505';
    END IF;
    IF v_existing.state='active' THEN RETURN v_existing.id; END IF;
    -- Reactivation keeps the same account reference. Rooms closed by the
    -- revocation stay closed; sessions get a new room when re-provisioned.
    UPDATE public.provider_connections SET state='active',revoked_at=NULL,
      authorized_by=v_actor,authorized_at=clock_timestamp() WHERE id=v_existing.id;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.account.activated','provider_connection',p_connection,clock_timestamp(),
        jsonb_build_object('ownerId',p_owner,'reactivated',true));
    RETURN v_existing.id;
  END IF;
  INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
    VALUES(p_connection,p_owner,'native','livekit-hosted','hosting:livekit','active','["media"]',v_actor,clock_timestamp());
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.account.activated','provider_connection',p_connection,clock_timestamp(),
      jsonb_build_object('ownerId',p_owner));
  RETURN p_connection;
END $$;

-- Revocation is terminal for the account binding. Open rooms close and
-- connection intents are revoked so no credential can be renewed.
CREATE FUNCTION becomuna_auth.revoke_native_media_connection(
  p_session uuid,p_digest text,p_owner uuid,p_connection uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_existing public.provider_connections%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_existing FROM public.provider_connections pc
    WHERE pc.id=p_connection AND pc.owner_id=p_owner AND pc.provider='native' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501'; END IF;
  IF v_existing.state='revoked' THEN RETURN v_existing.id; END IF;
  UPDATE public.provider_connections SET state='revoked',revoked_at=v_now WHERE id=v_existing.id;
  UPDATE public.native_meeting_connections mc SET revoked_at=v_now
    FROM public.native_meeting_room_instances mr
    WHERE mr.id=mc.room_instance_id AND mr.provider_connection_id=v_existing.id AND mc.revoked_at IS NULL;
  UPDATE public.native_meeting_room_instances SET closed_at=v_now
    WHERE provider_connection_id=v_existing.id AND closed_at IS NULL;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.account.revoked','provider_connection',v_existing.id,v_now,
      jsonb_build_object('ownerId',p_owner));
  RETURN v_existing.id;
END $$;

CREATE FUNCTION becomuna_auth.read_native_media_connection(
  p_session uuid,p_digest text,p_owner uuid
) RETURNS TABLE(connection_id uuid,state text,authorized_at timestamptz,revoked_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT pc.id,pc.state,pc.authorized_at,pc.revoked_at
    FROM public.provider_connections pc
    WHERE pc.owner_id=p_owner AND pc.provider='native' AND pc.account_key='livekit-hosted';
END $$;

-- Assigned instructional staff (or a delivery manager) may give a Class
-- Session native video. It reuses the existing meeting resource, version and
-- event association contracts; one current meeting per event still holds.
CREATE FUNCTION becomuna_auth.class_session_native_meeting_manager(
  p_actor uuid,p_occurrence uuid,p_operation uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
      SELECT 1 FROM public.session_staff ss
      WHERE ss.session_id=p_occurrence AND ss.person_id=p_actor
        AND ss.role IN ('teacher','instructor','facilitator'))
    OR EXISTS(
      SELECT 1 FROM public.class_sessions s JOIN public.class_staff_assignments a ON a.class_id=s.class_id
      WHERE s.id=p_occurrence AND a.person_id=p_actor AND a.role IN ('teacher','instructor','facilitator')
        AND a.valid_from<=clock_timestamp() AND (a.valid_to IS NULL OR a.valid_to>clock_timestamp()))
    OR EXISTS(
      SELECT 1 FROM public.class_sessions s JOIN public.classes c ON c.id=s.class_id
      WHERE s.id=p_occurrence
        AND becomuna_auth.has_role_permission(p_operation,c.deployment_id,c.id,'manage_delivery'));
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_native_meeting_manager(uuid,uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.provision_class_session_native_meeting(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_scope record;
  v_session record;
  v_connection uuid;
  v_current record;
  v_resource uuid;
  v_version uuid;
  v_meeting uuid;
  v_association uuid := gen_random_uuid();
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_occurrence);
  IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
    OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
    OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT s.id,s.event_id INTO v_session
    FROM public.class_sessions s
    JOIN public.calendar_events e ON e.id=s.event_id
    WHERE s.id=p_occurrence AND s.state IN ('scheduled','in_progress')
      AND s.delivery_mode IN ('online_live','blended','facilitated')
      AND e.state='scheduled' AND e.ends_at>v_now
    FOR UPDATE OF s;
  IF NOT FOUND OR NOT becomuna_auth.class_session_native_meeting_manager(v_actor,p_occurrence,v_scope.operation_id) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT pc.id INTO v_connection FROM public.provider_connections pc
    WHERE pc.owner_id=p_organization AND pc.provider='native' AND pc.state='active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Native media is not activated' USING ERRCODE='check_violation';
  END IF;
  SELECT a.id,r.provider,r.owner_id,mr.closed_at AS room_closed_at INTO v_current
    FROM public.event_virtual_meetings a JOIN public.external_resources r ON r.id=a.resource_id
    LEFT JOIN public.native_meeting_room_instances mr ON mr.association_id=a.id
    WHERE a.event_id=v_session.event_id AND a.detached_at IS NULL
    FOR UPDATE OF a;
  IF FOUND THEN
    IF v_current.provider<>'native' OR v_current.owner_id<>p_organization THEN
      RAISE EXCEPTION 'Another meeting is attached' USING ERRCODE='23505';
    END IF;
    IF v_current.room_closed_at IS NULL THEN
      RETURN v_current.id;
    END IF;
    -- Its room was closed by an account revocation: start a new association
    -- (and so a new room) for the same meeting resource.
    UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_current.id;
  END IF;
  -- One native meeting resource per event; reattaching after detachment
  -- reuses it rather than minting a second external key.
  SELECT r.id INTO v_resource FROM public.external_resources r
    WHERE r.owner_id=p_organization AND r.provider='native' AND r.resource_kind='meeting'
      AND r.external_key='event:'||v_session.event_id;
  IF NOT FOUND THEN
    v_resource := gen_random_uuid();
    INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,connection_id,created_by,state)
      VALUES(v_resource,p_organization,'native','meeting','event:'||v_session.event_id,v_connection,v_actor,'active');
    v_version := gen_random_uuid();
    -- The URL is a reserved, non-routable reference: native rooms are joined
    -- only through the authorized media command, never by link.
    INSERT INTO public.external_resource_versions(id,resource_id,revision,canonical_url,resolution_state,access_kind,resolved_by,resolved_at)
      VALUES(v_version,v_resource,1,'https://native-media.invalid/meetings/'||v_resource,'resolved','restricted',v_actor,v_now);
    v_meeting := gen_random_uuid();
    INSERT INTO public.virtual_meetings(id,owner_id,resource_id,state,created_by)
      VALUES(v_meeting,p_organization,v_resource,'active',v_actor);
  ELSE
    UPDATE public.external_resources SET connection_id=v_connection,state='active' WHERE id=v_resource;
    SELECT v.id INTO STRICT v_version FROM public.external_resource_versions v
      WHERE v.resource_id=v_resource ORDER BY v.revision DESC LIMIT 1;
    SELECT m.id INTO STRICT v_meeting FROM public.virtual_meetings m WHERE m.resource_id=v_resource;
    UPDATE public.virtual_meetings SET state='active' WHERE id=v_meeting;
  END IF;
  INSERT INTO public.event_virtual_meetings(id,event_id,meeting_id,resource_id,resource_version_id,consumer_id,attached_by,attached_at)
    VALUES(v_association,v_session.event_id,v_meeting,v_resource,v_version,p_organization,v_actor,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.provisioned','class_session',p_occurrence,v_now,
      jsonb_build_object('associationId',v_association,'meetingId',v_meeting,'resourceId',v_resource));
  RETURN v_association;
END $$;

-- Detaching ends the native room for this association. Provider evidence and
-- audit are kept; the meeting resource can be reattached later.
CREATE FUNCTION becomuna_auth.detach_class_session_native_meeting(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_scope record;
  v_association uuid;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_occurrence);
  IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
    OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
    OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site)
    OR NOT becomuna_auth.class_session_native_meeting_manager(v_actor,p_occurrence,v_scope.operation_id) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT a.id INTO v_association
    FROM public.class_sessions s
    JOIN public.event_virtual_meetings a ON a.event_id=s.event_id AND a.detached_at IS NULL
    JOIN public.external_resources r ON r.id=a.resource_id AND r.provider='native' AND r.owner_id=p_organization
    WHERE s.id=p_occurrence
    FOR UPDATE OF a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_association;
  UPDATE public.native_meeting_connections mc SET revoked_at=v_now
    FROM public.native_meeting_room_instances mr
    WHERE mr.id=mc.room_instance_id AND mr.association_id=v_association AND mc.revoked_at IS NULL;
  UPDATE public.native_meeting_room_instances SET closed_at=v_now
    WHERE association_id=v_association AND closed_at IS NULL;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.detached','class_session',p_occurrence,v_now,
      jsonb_build_object('associationId',v_association));
  RETURN v_association;
END $$;

-- What the current actor may do with this occurrence's online meeting now.
-- Concealment: an ineligible actor sees no meeting rather than an error.
CREATE FUNCTION becomuna_auth.class_session_meeting_status(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid
) RETURNS TABLE(meeting_kind text,can_join boolean,can_manage boolean,native_available boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_scope record;
  v_provider text;
  v_join boolean := false;
  v_manage boolean;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_occurrence);
  IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
    OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
    OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  v_manage := becomuna_auth.class_session_native_meeting_manager(v_actor,p_occurrence,v_scope.operation_id);
  SELECT r.provider INTO v_provider
    FROM public.class_sessions s
    JOIN public.event_virtual_meetings a ON a.event_id=s.event_id AND a.detached_at IS NULL
    JOIN public.external_resources r ON r.id=a.resource_id
    WHERE s.id=p_occurrence;
  BEGIN
    PERFORM 1 FROM becomuna_auth.resolve_class_session_meeting_eligibility(
      p_session,p_digest,p_occurrence,p_organization,p_operation,p_site,
      CASE WHEN v_provider='native' THEN 'native' ELSE 'external' END);
    v_join := FOUND;
  EXCEPTION WHEN insufficient_privilege THEN v_join := false;
  END;
  IF NOT v_manage AND NOT v_join THEN
    v_provider := NULL;
  END IF;
  RETURN QUERY SELECT
    CASE WHEN v_provider IS NULL THEN 'none' WHEN v_provider='native' THEN 'native' ELSE 'external' END,
    v_join,v_manage,
    EXISTS(SELECT 1 FROM public.provider_connections pc
      WHERE pc.owner_id=p_organization AND pc.provider='native' AND pc.state='active');
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.activate_native_media_connection(uuid,text,uuid,uuid),
  becomuna_auth.revoke_native_media_connection(uuid,text,uuid,uuid),
  becomuna_auth.read_native_media_connection(uuid,text,uuid),
  becomuna_auth.provision_class_session_native_meeting(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.detach_class_session_native_meeting(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.class_session_meeting_status(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.activate_native_media_connection(uuid,text,uuid,uuid),
  becomuna_auth.revoke_native_media_connection(uuid,text,uuid,uuid),
  becomuna_auth.read_native_media_connection(uuid,text,uuid),
  becomuna_auth.provision_class_session_native_meeting(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.detach_class_session_native_meeting(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.class_session_meeting_status(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
