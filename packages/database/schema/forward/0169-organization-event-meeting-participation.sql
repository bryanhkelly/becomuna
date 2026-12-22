-- 0169-organization-event-meeting-participation (WS-REALTIME).
-- Organizer controls for an organization event's Becomuna-hosted video:
-- a waiting room the organizer admits people from, speakers (presenters)
-- chosen among attendees, removal from the meeting, who joined, and marking
-- a registration attended or a no-show. People who belong to the event's
-- organization may join a published members event, as invitees and
-- registered people may.
--
-- The 0164 functions stay unchanged for the API that calls them. This adds a
-- second join, status and eligibility path that applies the new rules, so it
-- may be applied before the API release that uses it.

CREATE TABLE public.organization_event_meeting_settings (
  calendar_event_id uuid PRIMARY KEY REFERENCES public.calendar_events(id),
  admission_required boolean NOT NULL DEFAULT false,
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1)
);
COMMENT ON TABLE public.organization_event_meeting_settings IS
  'How an organization event''s Becomuna-hosted video admits people; absent means anyone eligible joins directly.';
REVOKE ALL ON TABLE public.organization_event_meeting_settings FROM PUBLIC,becomuna_app;

CREATE TABLE public.organization_event_meeting_admissions (
  id uuid PRIMARY KEY,
  calendar_event_id uuid NOT NULL REFERENCES public.calendar_events(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  state text NOT NULL CHECK (state IN ('waiting','admitted','denied','removed')),
  presenter boolean NOT NULL DEFAULT false,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by uuid REFERENCES public.persons(id),
  decided_at timestamptz,
  UNIQUE (calendar_event_id,person_id),
  CONSTRAINT organization_event_meeting_admissions_decision_check CHECK (
    (state='waiting') = (decided_by IS NULL AND decided_at IS NULL)),
  CONSTRAINT organization_event_meeting_admissions_presenter_check CHECK (
    NOT presenter OR state='admitted')
);
COMMENT ON TABLE public.organization_event_meeting_admissions IS
  'One person''s standing in an organization event''s video: waiting, admitted (optionally as a presenter), denied or removed. Not attendance.';
REVOKE ALL ON TABLE public.organization_event_meeting_admissions FROM PUBLIC,becomuna_app;

-- An invitee who has not declined, or a person registered for the event,
-- including one already marked attended while it runs.
CREATE FUNCTION becomuna_auth.organization_event_meeting_attendee(
  p_person uuid,p_event uuid,p_interest uuid,p_organization uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
      SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=p_event AND cp.person_id=p_person AND cp.role='invitee'
        AND cp.response_state IS DISTINCT FROM 'declined')
    OR EXISTS(
      SELECT 1 FROM public.interest_event_registrations r
      JOIN public.prospects pr ON pr.id=r.prospect_id
      WHERE r.event_id=p_interest AND r.state IN ('registered','attended')
        AND pr.person_id=p_person AND pr.owner_id=p_organization)
$$;

-- Everything that decides what the actor may do in the event's video.
CREATE FUNCTION becomuna_auth.organization_event_meeting_access(p_actor uuid,p_event uuid)
RETURNS TABLE(calendar_event_id uuid,interest_event_id uuid,operation_id uuid,
  organization_id uuid,event_state text,publication_state text,
  starts_at timestamptz,ends_at timestamptz,organizer boolean,attendee boolean,
  admission_required boolean,admission text,presenter boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.calendar_event_id,s.interest_event_id,s.operation_id,s.organization_id,
    s.event_state,s.publication_state,s.starts_at,s.ends_at,
    COALESCE(becomuna_auth.organization_event_authorized(s.operation_id),false),
    s.publication_state='published' AND (
      becomuna_auth.organization_event_meeting_attendee(
        p_actor,s.calendar_event_id,s.interest_event_id,s.organization_id)
      OR (i.visibility='members' AND EXISTS(
        SELECT 1 FROM becomuna_auth.actor_organizations() o
        WHERE o.organization_id=s.organization_id))),
    COALESCE(st.admission_required,false),
    a.state,
    COALESCE(a.presenter,false)
  FROM becomuna_auth.organization_event_media_scope(p_event) s
  JOIN public.interest_events i ON i.id=s.interest_event_id
  LEFT JOIN public.organization_event_meeting_settings st ON st.calendar_event_id=s.calendar_event_id
  LEFT JOIN public.organization_event_meeting_admissions a
    ON a.calendar_event_id=s.calendar_event_id AND a.person_id=p_actor
$$;

-- Who may join now, and the event's current native meeting. Organizers join
-- as presenters. Attendees join as participants, or as presenters once an
-- organizer makes them speakers; denied and removed people do not join, and
-- while admission is required only admitted people do.
CREATE FUNCTION becomuna_auth.organization_event_meeting_admission_eligibility(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(association_id uuid,meeting_id uuid,owner_id uuid,
  connection_id uuid,actor_id uuid,participation text,consumer_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_access record;
  v_meeting record;
BEGIN
  SELECT * INTO v_access FROM becomuna_auth.organization_event_meeting_access(v_actor,p_event);
  IF NOT FOUND OR v_access.event_state<>'scheduled'
    OR v_access.starts_at-interval '15 minutes'>v_now OR v_access.ends_at<=v_now THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  IF NOT v_access.organizer AND (NOT v_access.attendee
    OR v_access.admission IN ('denied','removed')
    OR (v_access.admission_required AND v_access.admission IS DISTINCT FROM 'admitted')) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT a.id AS association_id,m.id AS meeting_id,r.owner_id,r.connection_id
    INTO v_meeting
    FROM public.event_virtual_meetings a
    JOIN public.virtual_meetings m ON m.id=a.meeting_id AND m.resource_id=a.resource_id
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.external_resource_versions v ON v.id=a.resource_version_id AND v.resource_id=r.id
    JOIN public.provider_connections pc ON pc.id=r.connection_id AND pc.owner_id=r.owner_id
    WHERE a.event_id=v_access.calendar_event_id AND a.consumer_id=v_access.organization_id
      AND a.detached_at IS NULL AND a.grant_id IS NULL
      AND m.state='active' AND r.state='active' AND r.resource_kind='meeting'
      AND r.provider='native' AND r.owner_id=v_access.organization_id
      AND pc.provider='native' AND pc.state='active'
      AND v.resolution_state IN ('recognized','resolved','restricted');
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT v_meeting.association_id,v_meeting.meeting_id,v_meeting.owner_id,
    v_meeting.connection_id,v_actor,
    CASE WHEN v_access.organizer OR v_access.presenter THEN 'presenter' ELSE 'participant' END,
    v_access.organization_id;
END $$;

-- Room and connection intent, as authorize_native_organization_event_media_join,
-- with the admission rules above.
CREATE FUNCTION becomuna_auth.authorize_organization_event_meeting_join(
  p_session uuid,p_digest text,p_event uuid,p_request uuid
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
  SELECT * INTO STRICT target
    FROM becomuna_auth.organization_event_meeting_admission_eligibility(p_session,p_digest,p_event);
  INSERT INTO public.native_meeting_room_instances(id,association_id,owner_id,provider_connection_id,provider_room_name)
    VALUES(v_room_id,target.association_id,target.owner_id,target.connection_id,
      becomuna_auth.native_media_room_name(target.owner_id,v_room_id))
    ON CONFLICT (association_id) DO NOTHING;
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances mr
    WHERE mr.association_id=target.association_id FOR UPDATE;
  SELECT * INTO STRICT target
    FROM becomuna_auth.organization_event_meeting_admission_eligibility(p_session,p_digest,p_event);
  IF v_room.association_id IS DISTINCT FROM target.association_id
    OR v_room.closed_at IS NOT NULL
    OR v_room.owner_id IS DISTINCT FROM target.owner_id
    OR v_room.provider_connection_id IS DISTINCT FROM target.connection_id THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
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
      VALUES(gen_random_uuid(),target.actor_id,p_session,'meeting.native.join.authorized','calendar_event',p_event,clock_timestamp(),
        jsonb_build_object('associationId',target.association_id,'meetingId',target.meeting_id,
          'roomInstanceId',v_room.id,'connectionId',v_connection.id,'consumerId',target.consumer_id));
  END IF;
  RETURN QUERY SELECT v_room.owner_id,v_room.id,target.actor_id,v_connection.id,
    v_room.provider_connection_id,v_connection.participation,v_room.provider_room_name,v_connection.provider_identity;
END $$;

-- The actor's view of the event's video. Refuses people with no part in it.
CREATE FUNCTION becomuna_auth.organization_event_meeting_state(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(organization_id uuid,meeting_kind text,can_join boolean,can_manage boolean,
  native_available boolean,starts_at timestamptz,ends_at timestamptz,
  admission_required boolean,admission text,participation text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_access record;
  v_provider text;
  v_join boolean := false;
BEGIN
  SELECT * INTO v_access FROM becomuna_auth.organization_event_meeting_access(v_actor,p_event);
  IF NOT FOUND OR NOT (v_access.organizer OR v_access.attendee) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT r.provider INTO v_provider
    FROM public.event_virtual_meetings a
    JOIN public.external_resources r ON r.id=a.resource_id
    WHERE a.event_id=v_access.calendar_event_id AND a.detached_at IS NULL
    ORDER BY a.attached_at DESC LIMIT 1;
  IF v_provider='native' THEN
    BEGIN
      PERFORM 1 FROM becomuna_auth.organization_event_meeting_admission_eligibility(p_session,p_digest,p_event);
      v_join := FOUND;
    EXCEPTION WHEN insufficient_privilege THEN v_join := false;
    END;
  END IF;
  RETURN QUERY SELECT v_access.organization_id,
    CASE WHEN v_provider IS NULL THEN 'none' WHEN v_provider='native' THEN 'native' ELSE 'external' END,
    v_join,
    v_access.organizer AND v_access.event_state='scheduled' AND v_access.ends_at>clock_timestamp(),
    EXISTS(SELECT 1 FROM public.provider_connections pc
      WHERE pc.owner_id=v_access.organization_id AND pc.provider='native' AND pc.state='active'),
    v_access.starts_at,v_access.ends_at,v_access.admission_required,
    CASE WHEN v_access.organizer THEN 'admitted' ELSE COALESCE(v_access.admission,'none') END,
    CASE WHEN v_access.organizer OR v_access.presenter THEN 'presenter' ELSE 'participant' END;
END $$;

-- An attendee asks to be let in. Idempotent: a decided admission is
-- returned unchanged, and without required admission nobody waits.
CREATE FUNCTION becomuna_auth.request_organization_event_meeting_admission(
  p_session uuid,p_digest text,p_event uuid
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_access record;
  v_state text;
BEGIN
  SELECT * INTO v_access FROM becomuna_auth.organization_event_meeting_access(v_actor,p_event);
  IF NOT FOUND OR NOT (v_access.organizer OR v_access.attendee) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  IF v_access.organizer THEN RETURN 'admitted'; END IF;
  IF v_access.admission IS NOT NULL THEN RETURN v_access.admission; END IF;
  IF NOT v_access.admission_required THEN RETURN 'admitted'; END IF;
  IF v_access.event_state<>'scheduled' OR v_access.ends_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'organization event is closed' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.organization_event_meeting_admissions(id,calendar_event_id,person_id,state)
    VALUES(gen_random_uuid(),v_access.calendar_event_id,v_actor,'waiting')
    ON CONFLICT (calendar_event_id,person_id) DO NOTHING;
  SELECT a.state INTO STRICT v_state FROM public.organization_event_meeting_admissions a
    WHERE a.calendar_event_id=v_access.calendar_event_id AND a.person_id=v_actor;
  RETURN v_state;
END $$;

-- Lock the event for an organizer's change to its video participation.
CREATE FUNCTION becomuna_auth.lock_organization_event_meeting_participation(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(actor_id uuid,calendar_event_id uuid,interest_event_id uuid,organization_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_scope record;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.organization_event_media_scope(p_event);
  IF NOT FOUND OR NOT COALESCE(becomuna_auth.organization_event_authorized(v_scope.operation_id),false) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.calendar_events e WHERE e.id=v_scope.calendar_event_id FOR UPDATE;
  RETURN QUERY SELECT v_actor,v_scope.calendar_event_id,v_scope.interest_event_id,v_scope.organization_id;
END $$;

-- End a person's open connections to the event's rooms; the realtime worker
-- then disconnects them at the provider (0168).
CREATE FUNCTION becomuna_auth.revoke_organization_event_meeting_connections(
  p_event uuid,p_person uuid,p_at timestamptz
) RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH revoked AS (
    UPDATE public.native_meeting_connections mc SET revoked_at=p_at
      FROM public.native_meeting_room_instances mr
      JOIN public.event_virtual_meetings a ON a.id=mr.association_id
     WHERE mc.room_instance_id=mr.id AND a.event_id=p_event
       AND mc.actor_person_id=p_person AND mc.revoked_at IS NULL
    RETURNING mc.id)
  SELECT count(*)::integer FROM revoked
$$;

-- Require or stop requiring admission. Turning it off admits nobody who was
-- denied or removed.
CREATE FUNCTION becomuna_auth.set_organization_event_meeting_admission(
  p_session uuid,p_digest text,p_event uuid,p_required boolean
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_required IS NULL THEN
    RAISE EXCEPTION 'Invalid admission setting' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_meeting_participation(p_session,p_digest,p_event);
  INSERT INTO public.organization_event_meeting_settings AS s(calendar_event_id,admission_required,updated_by,updated_at)
    VALUES(v_lock.calendar_event_id,p_required,v_lock.actor_id,v_now)
    ON CONFLICT (calendar_event_id) DO UPDATE
      SET admission_required=EXCLUDED.admission_required,updated_by=EXCLUDED.updated_by,
        updated_at=EXCLUDED.updated_at,revision=s.revision+1
      WHERE s.admission_required IS DISTINCT FROM EXCLUDED.admission_required;
  IF FOUND THEN
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.admission.configured','calendar_event',
        v_lock.calendar_event_id,v_now,jsonb_build_object('admissionRequired',p_required));
  END IF;
  RETURN p_required;
END $$;

-- An organizer admits, denies or removes an attendee, or makes an admitted
-- attendee a speaker. Removing or denying someone, or changing whether they
-- present, ends their open connections; an admitted person rejoins with the
-- new role. Organizers cannot be removed from their own event.
CREATE FUNCTION becomuna_auth.decide_organization_event_meeting_admission(
  p_session uuid,p_digest text,p_event uuid,p_person uuid,p_state text,p_presenter boolean
) RETURNS TABLE(person_id uuid,state text,presenter boolean,revoked_connections integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_before public.organization_event_meeting_admissions%ROWTYPE;
  v_after public.organization_event_meeting_admissions%ROWTYPE;
  v_revoked integer := 0;
  v_attendee boolean;
BEGIN
  IF p_person IS NULL OR p_state IS NULL OR p_state NOT IN ('admitted','denied','removed')
    OR p_presenter IS NULL OR (p_presenter AND p_state<>'admitted') THEN
    RAISE EXCEPTION 'Invalid admission decision' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_meeting_participation(p_session,p_digest,p_event);
  IF p_person=v_lock.actor_id THEN
    RAISE EXCEPTION 'Organizers do not decide their own admission' USING ERRCODE='check_violation';
  END IF;
  -- The person must have a part in the event: an invitee, a registered
  -- person, someone who already asked or joined, or, for a members event,
  -- someone who belongs to the organization.
  SELECT becomuna_auth.organization_event_meeting_attendee(
      p_person,v_lock.calendar_event_id,v_lock.interest_event_id,v_lock.organization_id)
    OR EXISTS(SELECT 1 FROM public.organization_event_meeting_admissions a
      WHERE a.calendar_event_id=v_lock.calendar_event_id AND a.person_id=p_person)
    OR EXISTS(SELECT 1 FROM public.native_meeting_connections mc
      JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
      JOIN public.event_virtual_meetings ev ON ev.id=mr.association_id
      WHERE ev.event_id=v_lock.calendar_event_id AND mc.actor_person_id=p_person)
    OR EXISTS(SELECT 1 FROM public.interest_events i
      JOIN public.role_assignments ra ON ra.person_id=p_person AND ra.revoked_at IS NULL
        AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
      JOIN public.entity_refs s ON s.id=ra.scope_id
      LEFT JOIN public.operations op_direct ON op_direct.id=s.operation_id
      LEFT JOIN public.classes c ON c.id=s.class_id
      LEFT JOIN public.deployments d ON d.id=COALESCE(s.deployment_id,c.deployment_id)
      LEFT JOIN public.operations op_dep ON op_dep.id=d.operation_id
      WHERE i.id=v_lock.interest_event_id AND i.visibility='members'
        AND COALESCE(s.organization_id,op_direct.operator_id,op_dep.operator_id)=v_lock.organization_id)
    INTO v_attendee;
  IF NOT v_attendee THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_before FROM public.organization_event_meeting_admissions a
    WHERE a.calendar_event_id=v_lock.calendar_event_id AND a.person_id=p_person FOR UPDATE;
  IF FOUND AND v_before.state=p_state AND v_before.presenter=p_presenter THEN
    RETURN QUERY SELECT p_person,v_before.state,v_before.presenter,0;
    RETURN;
  END IF;
  INSERT INTO public.organization_event_meeting_admissions AS a(
      id,calendar_event_id,person_id,state,presenter,requested_at,decided_by,decided_at)
    VALUES(gen_random_uuid(),v_lock.calendar_event_id,p_person,p_state,p_presenter,v_now,v_lock.actor_id,v_now)
    ON CONFLICT (calendar_event_id,person_id) DO UPDATE
      SET state=EXCLUDED.state,presenter=EXCLUDED.presenter,
        decided_by=EXCLUDED.decided_by,decided_at=EXCLUDED.decided_at
    RETURNING * INTO v_after;
  IF p_state<>'admitted' OR COALESCE(v_before.presenter,false) IS DISTINCT FROM p_presenter THEN
    v_revoked := becomuna_auth.revoke_organization_event_meeting_connections(
      v_lock.calendar_event_id,p_person,v_now);
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.admission.decided','calendar_event',
      v_lock.calendar_event_id,v_now,jsonb_build_object('personId',p_person,'state',p_state,
        'presenter',p_presenter,'previousState',v_before.state,'revokedConnections',v_revoked));
  RETURN QUERY SELECT p_person,v_after.state,v_after.presenter,v_revoked;
END $$;

-- Who is waiting, admitted, denied or removed, and who joined: each person's
-- first join, last time seen and connected time from authenticated provider
-- observations, with their registration. A join is not attendance.
CREATE FUNCTION becomuna_auth.organization_event_meeting_participants(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(person_id uuid,display_name text,invited boolean,registration_id uuid,
  registration_state text,admission text,presenter boolean,first_joined_at timestamptz,
  last_seen_at timestamptz,connected boolean,connected_seconds integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_meeting_participation(p_session,p_digest,p_event);
  RETURN QUERY
  WITH connections AS (
    SELECT mc.id,mc.actor_person_id
      FROM public.native_meeting_connections mc
      JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
      JOIN public.event_virtual_meetings ev ON ev.id=mr.association_id
     WHERE ev.event_id=v_lock.calendar_event_id
  ), spans AS (
    SELECT c.actor_person_id,
      min(o.occurred_at) FILTER (WHERE o.event_kind='participant_joined') AS joined_at,
      max(o.occurred_at) AS seen_at,
      bool_or(o.event_kind='participant_joined') AND
        count(*) FILTER (WHERE o.event_kind='participant_joined')
          > count(*) FILTER (WHERE o.event_kind<>'participant_joined') AS open
      FROM connections c
      JOIN public.native_media_observations o ON o.connection_id=c.id
     GROUP BY c.id,c.actor_person_id
  ), people AS (
    SELECT s.actor_person_id AS person_id,min(s.joined_at) AS first_joined_at,
      max(s.seen_at) AS last_seen_at,bool_or(s.open) AS connected,
      sum(extract(epoch FROM (CASE WHEN s.open THEN v_now ELSE s.seen_at END)
        - s.joined_at))::integer AS connected_seconds
      FROM spans s WHERE s.joined_at IS NOT NULL
     GROUP BY s.actor_person_id
  ), everyone AS (
    SELECT p.person_id FROM people p
    UNION SELECT a.person_id FROM public.organization_event_meeting_admissions a
      WHERE a.calendar_event_id=v_lock.calendar_event_id
    UNION SELECT c.actor_person_id FROM connections c
  )
  SELECT e.person_id,
    COALESCE(NULLIF(btrim(pe.preferred_name),''),btrim(concat_ws(' ',pe.given_name,pe.family_name))),
    EXISTS(SELECT 1 FROM public.calendar_participants cp WHERE cp.event_id=v_lock.calendar_event_id
      AND cp.person_id=e.person_id AND cp.role='invitee'),
    reg.id,reg.state,a.state,COALESCE(a.presenter,false),
    p.first_joined_at,p.last_seen_at,COALESCE(p.connected,false),COALESCE(p.connected_seconds,0)
  FROM everyone e
  JOIN public.persons pe ON pe.id=e.person_id
  LEFT JOIN people p ON p.person_id=e.person_id
  LEFT JOIN public.organization_event_meeting_admissions a
    ON a.calendar_event_id=v_lock.calendar_event_id AND a.person_id=e.person_id
  LEFT JOIN LATERAL (
    SELECT r.id,r.state FROM public.interest_event_registrations r
      JOIN public.prospects pr ON pr.id=r.prospect_id
     WHERE r.event_id=v_lock.interest_event_id AND pr.person_id=e.person_id
       AND pr.owner_id=v_lock.organization_id
     ORDER BY r.created_at DESC,r.id LIMIT 1) reg ON true
  ORDER BY (a.state='waiting') DESC NULLS LAST,p.first_joined_at NULLS LAST,e.person_id;
END $$;

-- Mark a registration of the event attended or a no-show, or back to
-- registered. Cancelled registrations stay cancelled.
CREATE FUNCTION becomuna_auth.record_organization_event_attendance(
  p_session uuid,p_digest text,p_event uuid,p_registration uuid,p_state text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_before text;
BEGIN
  IF p_registration IS NULL OR p_state IS NULL OR p_state NOT IN ('registered','attended','no_show') THEN
    RAISE EXCEPTION 'Invalid attendance' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_meeting_participation(p_session,p_digest,p_event);
  SELECT r.state INTO v_before FROM public.interest_event_registrations r
    WHERE r.id=p_registration AND r.event_id=v_lock.interest_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  IF v_before='cancelled' THEN
    RAISE EXCEPTION 'registration is cancelled' USING ERRCODE='check_violation';
  END IF;
  IF v_before=p_state THEN RETURN p_state; END IF;
  UPDATE public.interest_event_registrations SET state=p_state WHERE id=p_registration;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'event.registration.attendance_recorded','interest_event_registration',
      p_registration,clock_timestamp(),jsonb_build_object('eventId',v_lock.calendar_event_id,'state',p_state,'previousState',v_before));
  RETURN p_state;
END $$;

-- Where a person is connected now, so an organizer can mute them at the
-- provider. Returns nothing when they have no open connection.
CREATE FUNCTION becomuna_auth.organization_event_meeting_participant_target(
  p_session uuid,p_digest text,p_event uuid,p_person uuid
) RETURNS TABLE(provider_room_name text,provider_identity text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_meeting_participation(p_session,p_digest,p_event);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.participant.mute_requested','calendar_event',
      v_lock.calendar_event_id,clock_timestamp(),jsonb_build_object('personId',p_person));
  RETURN QUERY
  SELECT mr.provider_room_name,mc.provider_identity
    FROM public.native_meeting_connections mc
    JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
    JOIN public.event_virtual_meetings ev ON ev.id=mr.association_id
   WHERE ev.event_id=v_lock.calendar_event_id AND ev.detached_at IS NULL
     AND mr.closed_at IS NULL AND mc.actor_person_id=p_person AND mc.revoked_at IS NULL
   ORDER BY mc.authorized_at,mc.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.organization_event_meeting_attendee(uuid,uuid,uuid,uuid),
  becomuna_auth.organization_event_meeting_access(uuid,uuid),
  becomuna_auth.organization_event_meeting_admission_eligibility(uuid,text,uuid),
  becomuna_auth.lock_organization_event_meeting_participation(uuid,text,uuid),
  becomuna_auth.revoke_organization_event_meeting_connections(uuid,uuid,timestamptz)
  FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.authorize_organization_event_meeting_join(uuid,text,uuid,uuid),
  becomuna_auth.organization_event_meeting_state(uuid,text,uuid),
  becomuna_auth.request_organization_event_meeting_admission(uuid,text,uuid),
  becomuna_auth.set_organization_event_meeting_admission(uuid,text,uuid,boolean),
  becomuna_auth.decide_organization_event_meeting_admission(uuid,text,uuid,uuid,text,boolean),
  becomuna_auth.organization_event_meeting_participants(uuid,text,uuid),
  becomuna_auth.record_organization_event_attendance(uuid,text,uuid,uuid,text),
  becomuna_auth.organization_event_meeting_participant_target(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_organization_event_meeting_join(uuid,text,uuid,uuid),
  becomuna_auth.organization_event_meeting_state(uuid,text,uuid),
  becomuna_auth.request_organization_event_meeting_admission(uuid,text,uuid),
  becomuna_auth.set_organization_event_meeting_admission(uuid,text,uuid,boolean),
  becomuna_auth.decide_organization_event_meeting_admission(uuid,text,uuid,uuid,text,boolean),
  becomuna_auth.organization_event_meeting_participants(uuid,text,uuid),
  becomuna_auth.record_organization_event_attendance(uuid,text,uuid,uuid,text),
  becomuna_auth.organization_event_meeting_participant_target(uuid,text,uuid,uuid) TO becomuna_app;
