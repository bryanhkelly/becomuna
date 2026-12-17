-- Unallocated native media candidate. The serial migration owner must reconcile
-- the logical model and compiler before registering it. This is not an active
-- schema or HTTP contract. Native provider names are opaque correlation keys;
-- never store join credentials or interpret them as verified attendance.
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
