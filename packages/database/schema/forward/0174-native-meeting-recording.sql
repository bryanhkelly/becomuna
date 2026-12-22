-- 0174-native-meeting-recording (WS-REALTIME).
-- Recording Becomuna-hosted video: organization events, appointments and
-- Class Sessions. The product owner decided: only organizers start or stop a
-- recording (for an appointment its owner, for a Class Session its session
-- managers); everyone in the meeting is told while it records, and joining
-- after that notice is consent; recordings are stored privately in the
-- recordings folder of the deployment's storage bucket, visible only to the
-- people who may record, and kept 90 days.
--
-- LiveKit Egress records the room and uploads the file itself. The API
-- records a recording and calls the provider in one transaction, so a start
-- or stop the provider refuses leaves no record. The restricted realtime
-- worker then follows each recording at the provider, stops one whose
-- meeting is over, and deletes the stored file once it expires.
--
-- An organization event has a meeting host, assigned when the event is
-- created (by default the organizer who creates it) and changeable by its
-- organizers. The host runs the meeting like an organizer. A recording is of
-- the whole meeting or of the host only: LiveKit then records just the host's
-- camera, microphone and screen share. A Class Session records only the
-- person recording it, until a consent rule for minors exists.
--
-- Changes one existing function: organization_event_meeting_access (0169)
-- now counts the event's meeting host as an organizer.

CREATE TABLE public.native_meeting_recordings (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  calendar_event_id uuid NOT NULL REFERENCES public.calendar_events(id),
  room_instance_id uuid NOT NULL REFERENCES public.native_meeting_room_instances(id),
  provider_connection_id uuid NOT NULL REFERENCES public.provider_connections(id),
  object_key text NOT NULL UNIQUE
    CHECK (object_key ~ '^recordings/[0-9a-f-]{36}/[0-9a-f-]{36}\.mp4$'),
  state text NOT NULL
    CHECK (state IN ('starting','recording','stopping','available','failed','expired')),
  egress_id text CHECK (egress_id ~ '^EG_[A-Za-z0-9]{1,64}$'),
  started_by uuid NOT NULL REFERENCES public.persons(id),
  mode text NOT NULL CHECK (mode IN ('room','host')),
  recorded_person_id uuid REFERENCES public.persons(id),
  requested_at timestamptz NOT NULL,
  stopped_by uuid REFERENCES public.persons(id),
  stop_requested_at timestamptz,
  recording_started_at timestamptz,
  ended_at timestamptz,
  size_bytes bigint CHECK (size_bytes >= 0),
  duration_ms bigint CHECK (duration_ms >= 0),
  failure text CHECK (char_length(failure) BETWEEN 1 AND 200),
  expires_at timestamptz,
  deleted_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  leased_until timestamptz,
  CONSTRAINT native_meeting_recordings_egress_check CHECK (
    state IN ('starting','failed') OR egress_id IS NOT NULL),
  CONSTRAINT native_meeting_recordings_available_check CHECK (
    state <> 'available' OR (ended_at IS NOT NULL AND expires_at IS NOT NULL)),
  CONSTRAINT native_meeting_recordings_expired_check CHECK (
    (state = 'expired') = (deleted_at IS NOT NULL)),
  CONSTRAINT native_meeting_recordings_stop_check CHECK (
    (stopped_by IS NULL) = (stop_requested_at IS NULL)),
  CONSTRAINT native_meeting_recordings_host_check CHECK (
    (mode = 'host') = (recorded_person_id IS NOT NULL))
);
COMMENT ON TABLE public.native_meeting_recordings IS
  'Recordings of a native meeting (organization event, appointment or Class Session) started by its organizers: provider egress, stored file and its 90-day expiry. Not attendance.';
CREATE UNIQUE INDEX native_meeting_recordings_one_active
  ON public.native_meeting_recordings(room_instance_id)
  WHERE state IN ('starting','recording','stopping');
REVOKE ALL ON TABLE public.native_meeting_recordings FROM PUBLIC,becomuna_app,becomuna_realtime_worker;

-- The person who hosts an organization event's online meeting, when it is
-- not the organizer who created the event.
CREATE TABLE public.organization_event_meeting_hosts (
  calendar_event_id uuid PRIMARY KEY REFERENCES public.calendar_events(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  assigned_by uuid NOT NULL REFERENCES public.persons(id),
  assigned_at timestamptz NOT NULL
);
COMMENT ON TABLE public.organization_event_meeting_hosts IS
  'The meeting host of an organization event, assigned by its organizers; without a row the organizer who created the event hosts.';
REVOKE ALL ON TABLE public.organization_event_meeting_hosts FROM PUBLIC,becomuna_app,becomuna_realtime_worker;

-- An organization event's meeting host, by its calendar event.
CREATE FUNCTION becomuna_auth.organization_event_meeting_host(p_event uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT COALESCE(h.person_id,i.organizer_person_id)
    FROM public.interest_events i
    LEFT JOIN public.organization_event_meeting_hosts h ON h.calendar_event_id=i.event_id
   WHERE i.event_id=p_event
   ORDER BY i.id LIMIT 1
$$;

-- 0169's meeting access, with the meeting host counted as an organizer.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_meeting_access(p_actor uuid,p_event uuid)
RETURNS TABLE(calendar_event_id uuid,interest_event_id uuid,operation_id uuid,
  organization_id uuid,event_state text,publication_state text,
  starts_at timestamptz,ends_at timestamptz,organizer boolean,attendee boolean,
  admission_required boolean,admission text,presenter boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.calendar_event_id,s.interest_event_id,s.operation_id,s.organization_id,
    s.event_state,s.publication_state,s.starts_at,s.ends_at,
    COALESCE(becomuna_auth.organization_event_authorized(s.operation_id),false)
      OR p_actor IS NOT DISTINCT FROM COALESCE(h.person_id,i.organizer_person_id),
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
  LEFT JOIN public.organization_event_meeting_hosts h ON h.calendar_event_id=s.calendar_event_id
  LEFT JOIN public.organization_event_meeting_settings st ON st.calendar_event_id=s.calendar_event_id
  LEFT JOIN public.organization_event_meeting_admissions a
    ON a.calendar_event_id=s.calendar_event_id AND a.person_id=p_actor
$$;

-- The meeting host of an organization event, for its organizers.
CREATE FUNCTION becomuna_auth.organization_event_meeting_host_of(p_event uuid)
RETURNS TABLE(person_id uuid,display_name text,assigned boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  ev becomuna_auth.organization_event;
BEGIN
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(ev.operation_id);
  IF becomuna_auth.organization_event_authorized(ev.operation_id) IS NOT TRUE THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT p.id,
      COALESCE(NULLIF(btrim(p.preferred_name),''),btrim(concat_ws(' ',p.given_name,p.family_name))),
      h.person_id IS NOT NULL
    FROM public.persons p
    LEFT JOIN public.organization_event_meeting_hosts h ON h.calendar_event_id=ev.calendar_event_id
   WHERE p.id=becomuna_auth.organization_event_meeting_host(ev.calendar_event_id);
END $$;

-- An organizer assigns the event's meeting host: an active person taking
-- part in the event's operation, as for invitees, or the organizer who
-- created the event, which returns to the default.
CREATE FUNCTION becomuna_auth.set_organization_event_meeting_host(
  p_session uuid,p_digest text,p_event uuid,p_person uuid
) RETURNS TABLE(person_id uuid,display_name text,assigned boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid;
  ev becomuna_auth.organization_event;
  v_now timestamptz := clock_timestamp();
BEGIN
  v_actor:=becomuna_auth.lock_organization_event(p_session,p_digest,p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_state<>'scheduled' OR ev.ends_at<=v_now THEN
    RAISE EXCEPTION 'organization event is closed' USING ERRCODE='check_violation';
  END IF;
  IF p_person IS NULL OR (p_person IS DISTINCT FROM ev.organizer_person_id AND (
      NOT EXISTS (SELECT 1 FROM public.persons p WHERE p.id=p_person AND p.status='active')
      OR becomuna_auth.personal_calendar_operation_person(ev.operation_id,p_person) IS NOT TRUE)) THEN
    RAISE EXCEPTION 'meeting host is not part of the operation' USING ERRCODE='check_violation';
  END IF;
  IF becomuna_auth.organization_event_meeting_host(ev.calendar_event_id) IS DISTINCT FROM p_person THEN
    IF p_person=ev.organizer_person_id THEN
      DELETE FROM public.organization_event_meeting_hosts h WHERE h.calendar_event_id=ev.calendar_event_id;
    ELSE
      INSERT INTO public.organization_event_meeting_hosts(calendar_event_id,person_id,assigned_by,assigned_at)
        VALUES(ev.calendar_event_id,p_person,v_actor,v_now)
        ON CONFLICT (calendar_event_id) DO UPDATE
          SET person_id=EXCLUDED.person_id,assigned_by=EXCLUDED.assigned_by,assigned_at=EXCLUDED.assigned_at;
    END IF;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'organization_event.meeting_host_assigned','calendar_event',
        ev.calendar_event_id,v_now,jsonb_build_object('personId',p_person));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_meeting_host_of(p_event);
END $$;

-- Who may record a meeting and who is told it is recorded, for the three
-- kinds of native video:
--  * event: an organization event; its organizers record, its attendees are
--    told (0164, 0169);
--  * appointment: a person's appointment; its owner records, invitees who
--    have not declined are told (0171);
--  * session: a Class Session; its session managers (assigned teaching staff
--    or people who manage delivery) record, enrolled learners are told
--    (0132). Its organization, operation and site must be the workspace the
--    caller selected.
-- The host is who a host-only recording records: the event's meeting host,
-- the appointment's owner; none for a Class Session, where the person
-- recording records themselves.
CREATE FUNCTION becomuna_auth.native_recording_access(
  p_actor uuid,p_kind text,p_subject uuid,p_organization uuid,p_operation uuid,p_site uuid
) RETURNS TABLE(calendar_event_id uuid,organization_id uuid,event_state text,
  starts_at timestamptz,ends_at timestamptz,recorder boolean,attendee boolean,host_person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_scope record;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_kind='event' THEN
    RETURN QUERY SELECT a.calendar_event_id,a.organization_id,a.event_state,a.starts_at,a.ends_at,
        a.organizer,a.attendee,becomuna_auth.organization_event_meeting_host(a.calendar_event_id)
      FROM becomuna_auth.organization_event_meeting_access(p_actor,p_subject) a;
  ELSIF p_kind='appointment' THEN
    RETURN QUERY SELECT a.calendar_event_id,a.organization_id,a.event_state,a.starts_at,a.ends_at,
        a.owner,a.attendee,s.owner_person_id
      FROM becomuna_auth.appointment_meeting_access(p_actor,p_subject) a
      JOIN becomuna_auth.appointment_meeting_scope(p_subject) s ON s.calendar_event_id=a.calendar_event_id;
  ELSIF p_kind='session' THEN
    SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_subject);
    IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
      OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
      OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site) THEN
      RETURN;
    END IF;
    RETURN QUERY SELECT e.id,v_scope.organization_id,e.state,e.starts_at,e.ends_at,
        becomuna_auth.class_session_native_meeting_manager(p_actor,s.id,v_scope.operation_id),
        EXISTS(SELECT 1 FROM public.class_enrollments ce
          JOIN public.enrollments en ON en.id=ce.enrollment_id
          WHERE ce.class_id=s.class_id AND ce.person_id=p_actor AND ce.state='active'
            AND ce.starts_at<=v_now AND (ce.ends_at IS NULL OR ce.ends_at>v_now)
            AND en.state='active' AND en.starts_at<=v_now AND (en.ends_at IS NULL OR en.ends_at>v_now)),
        NULL::uuid
      FROM public.class_sessions s
      JOIN public.calendar_events e ON e.id=s.event_id
     WHERE s.id=p_subject;
  ELSE
    RAISE EXCEPTION 'Invalid recording' USING ERRCODE='22023';
  END IF;
END $$;

-- The meeting's current open native room: the one being recorded.
CREATE FUNCTION becomuna_auth.native_recording_open_room(p_event uuid)
RETURNS TABLE(room_instance_id uuid,provider_room_name text,provider_connection_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT mr.id,mr.provider_room_name,mr.provider_connection_id
    FROM public.event_virtual_meetings a
    JOIN public.external_resources r ON r.id=a.resource_id AND r.provider='native'
    JOIN public.native_meeting_room_instances mr ON mr.association_id=a.id
    JOIN public.provider_connections pc ON pc.id=mr.provider_connection_id AND pc.state='active'
   WHERE a.event_id=p_event AND a.detached_at IS NULL AND mr.closed_at IS NULL
   ORDER BY mr.created_at DESC,mr.id
   LIMIT 1
$$;

-- The caller's access, refused (42501) unless they record or, when
-- p_recorder is false, may at least be told.
CREATE FUNCTION becomuna_auth.require_native_recording_access(
  p_session uuid,p_digest text,p_kind text,p_subject uuid,
  p_organization uuid,p_operation uuid,p_site uuid,p_recorder boolean
) RETURNS TABLE(actor_id uuid,calendar_event_id uuid,organization_id uuid,event_state text,
  starts_at timestamptz,ends_at timestamptz,recorder boolean,host_person_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_access record;
BEGIN
  SELECT * INTO v_access FROM becomuna_auth.native_recording_access(
    v_actor,p_kind,p_subject,p_organization,p_operation,p_site);
  IF NOT FOUND OR NOT (v_access.recorder OR (NOT p_recorder AND v_access.attendee)) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT v_actor,v_access.calendar_event_id,v_access.organization_id,v_access.event_state,
    v_access.starts_at,v_access.ends_at,v_access.recorder,
    CASE WHEN p_kind='session' THEN v_actor ELSE v_access.host_person_id END;
END $$;

-- A recorder starts recording the meeting while it is open: from 15 minutes
-- before it starts until it ends, of the whole meeting ('room') or of the
-- host only ('host'), who must then be connected. A Class Session records
-- only the host. Returns what the API sends the provider, with the host's
-- provider identity for a host recording; the same id twice returns the
-- same recording.
CREATE FUNCTION becomuna_auth.begin_meeting_recording(
  p_session uuid,p_digest text,p_kind text,p_subject uuid,
  p_organization uuid,p_operation uuid,p_site uuid,p_recording uuid,p_mode text
) RETURNS TABLE(recording_id uuid,state text,provider_room_name text,object_key text,
  provider_connection_id uuid,mode text,provider_identity text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_access record;
  v_room record;
  v_now timestamptz := clock_timestamp();
  v_key text;
  v_identity text;
BEGIN
  IF p_recording IS NULL OR p_mode IS NULL OR p_mode NOT IN ('room','host') THEN
    RAISE EXCEPTION 'Invalid recording' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT v_access FROM becomuna_auth.require_native_recording_access(
    p_session,p_digest,p_kind,p_subject,p_organization,p_operation,p_site,true);
  PERFORM 1 FROM public.calendar_events e WHERE e.id=v_access.calendar_event_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.native_meeting_recordings r WHERE r.id=p_recording) THEN
    RETURN QUERY SELECT r.id,r.state,mr.provider_room_name,r.object_key,r.provider_connection_id,
        r.mode,mc.provider_identity
      FROM public.native_meeting_recordings r
      JOIN public.native_meeting_room_instances mr ON mr.id=r.room_instance_id
      LEFT JOIN LATERAL (SELECT c.provider_identity FROM public.native_meeting_connections c
        WHERE c.room_instance_id=r.room_instance_id AND c.actor_person_id=r.recorded_person_id
        ORDER BY c.authorized_at DESC,c.id LIMIT 1) mc ON true
     WHERE r.id=p_recording AND r.calendar_event_id=v_access.calendar_event_id
       AND r.started_by=v_access.actor_id AND r.mode=p_mode;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid recording' USING ERRCODE='22023';
    END IF;
    RETURN;
  END IF;
  IF p_kind='session' AND p_mode<>'host' THEN
    RAISE EXCEPTION 'A Class Session records only the host' USING ERRCODE='check_violation';
  END IF;
  IF v_access.event_state<>'scheduled' OR v_access.ends_at<=v_now
    OR v_access.starts_at-interval '15 minutes'>v_now THEN
    RAISE EXCEPTION 'The meeting is not open for recording' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_room FROM becomuna_auth.native_recording_open_room(v_access.calendar_event_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The meeting has no open online video to record' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS(SELECT 1 FROM public.native_meeting_recordings r
     WHERE r.room_instance_id=v_room.room_instance_id AND r.state IN ('starting','recording','stopping')) THEN
    RAISE EXCEPTION 'The meeting is already being recorded' USING ERRCODE='23505';
  END IF;
  IF p_mode='host' THEN
    -- The host's connection the provider last saw join and not leave.
    SELECT c.provider_identity INTO v_identity
      FROM public.native_meeting_connections c
     WHERE c.room_instance_id=v_room.room_instance_id AND c.actor_person_id=v_access.host_person_id
       AND c.revoked_at IS NULL
       AND (SELECT count(*) FILTER (WHERE o.event_kind='participant_joined')
              > count(*) FILTER (WHERE o.event_kind<>'participant_joined')
              FROM public.native_media_observations o WHERE o.connection_id=c.id)
     ORDER BY c.authorized_at DESC,c.id LIMIT 1;
    IF v_identity IS NULL THEN
      RAISE EXCEPTION 'The host is not in the meeting' USING ERRCODE='check_violation';
    END IF;
  END IF;
  v_key := 'recordings/'||v_access.organization_id::text||'/'||p_recording::text||'.mp4';
  INSERT INTO public.native_meeting_recordings(id,organization_id,calendar_event_id,room_instance_id,
      provider_connection_id,object_key,state,started_by,mode,recorded_person_id,requested_at)
    VALUES(p_recording,v_access.organization_id,v_access.calendar_event_id,v_room.room_instance_id,
      v_room.provider_connection_id,v_key,'starting',v_access.actor_id,p_mode,
      CASE WHEN p_mode='host' THEN v_access.host_person_id END,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_access.actor_id,p_session,'meeting.native.recording.started','calendar_event',
      v_access.calendar_event_id,v_now,jsonb_build_object('recordingId',p_recording,'kind',p_kind,'mode',p_mode));
  RETURN QUERY SELECT p_recording,'starting'::text,v_room.provider_room_name,v_key,v_room.provider_connection_id,
    p_mode,v_identity;
END $$;

-- The provider accepted the recording: it is now recording. Only the person
-- who began it confirms it.
CREATE FUNCTION becomuna_auth.confirm_meeting_recording(
  p_session uuid,p_digest text,p_recording uuid,p_egress text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  IF p_egress IS NULL OR p_egress !~ '^EG_[A-Za-z0-9]{1,64}$' THEN
    RAISE EXCEPTION 'Invalid recording' USING ERRCODE='22023';
  END IF;
  UPDATE public.native_meeting_recordings r SET state='recording',egress_id=p_egress
   WHERE r.id=p_recording AND r.started_by=v_actor AND r.state='starting';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid recording' USING ERRCODE='22023';
  END IF;
  RETURN 'recording';
END $$;

-- A recorder stops the meeting's recording. Returns what the API tells the
-- provider; no row when nothing is being recorded.
CREATE FUNCTION becomuna_auth.stop_meeting_recording(
  p_session uuid,p_digest text,p_kind text,p_subject uuid,
  p_organization uuid,p_operation uuid,p_site uuid
) RETURNS TABLE(recording_id uuid,egress_id text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_access record;
  v_now timestamptz := clock_timestamp();
  v_recording record;
BEGIN
  SELECT * INTO STRICT v_access FROM becomuna_auth.require_native_recording_access(
    p_session,p_digest,p_kind,p_subject,p_organization,p_operation,p_site,true);
  PERFORM 1 FROM public.calendar_events e WHERE e.id=v_access.calendar_event_id FOR UPDATE;
  SELECT r.id,r.egress_id,r.state INTO v_recording FROM public.native_meeting_recordings r
   WHERE r.calendar_event_id=v_access.calendar_event_id AND r.state IN ('recording','stopping')
   ORDER BY r.requested_at DESC,r.id LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF v_recording.state='recording' THEN
    UPDATE public.native_meeting_recordings r
       SET state='stopping',stopped_by=v_access.actor_id,stop_requested_at=v_now
     WHERE r.id=v_recording.id;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_access.actor_id,p_session,'meeting.native.recording.stopped','calendar_event',
        v_access.calendar_event_id,v_now,jsonb_build_object('recordingId',v_recording.id,'kind',p_kind));
  END IF;
  RETURN QUERY SELECT v_recording.id,v_recording.egress_id;
END $$;

-- Whether the meeting is being recorded and how (the whole meeting or the
-- host only), for everyone who may join it; whether this person may start
-- or stop recording now, and whether they may record the whole meeting.
CREATE FUNCTION becomuna_auth.meeting_recording_state(
  p_session uuid,p_digest text,p_kind text,p_subject uuid,
  p_organization uuid,p_operation uuid,p_site uuid
) RETURNS TABLE(recording boolean,can_record boolean,mode text,room_allowed boolean,host_name text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_access record;
BEGIN
  SELECT * INTO STRICT v_access FROM becomuna_auth.require_native_recording_access(
    p_session,p_digest,p_kind,p_subject,p_organization,p_operation,p_site,false);
  RETURN QUERY SELECT
    active.id IS NOT NULL,
    v_access.recorder AND EXISTS(SELECT 1 FROM becomuna_auth.native_recording_open_room(v_access.calendar_event_id)),
    active.mode,
    v_access.recorder AND p_kind<>'session',
    (SELECT COALESCE(NULLIF(btrim(p.preferred_name),''),btrim(concat_ws(' ',p.given_name,p.family_name)))
       FROM public.persons p WHERE p.id=v_access.host_person_id)
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (SELECT r.id,r.mode FROM public.native_meeting_recordings r
      WHERE r.calendar_event_id=v_access.calendar_event_id AND r.state IN ('starting','recording','stopping')
      ORDER BY r.requested_at DESC,r.id LIMIT 1) active ON true;
END $$;

-- The meeting's recordings, for its recorders, newest first.
CREATE FUNCTION becomuna_auth.meeting_recordings(
  p_session uuid,p_digest text,p_kind text,p_subject uuid,
  p_organization uuid,p_operation uuid,p_site uuid
) RETURNS TABLE(recording_id uuid,state text,started_by_name text,requested_at timestamptz,
  ended_at timestamptz,duration_ms bigint,size_bytes bigint,expires_at timestamptz,failure text,
  mode text,recorded_name text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_access record;
BEGIN
  SELECT * INTO STRICT v_access FROM becomuna_auth.require_native_recording_access(
    p_session,p_digest,p_kind,p_subject,p_organization,p_operation,p_site,true);
  RETURN QUERY SELECT r.id,r.state,
      COALESCE(NULLIF(btrim(p.preferred_name),''),btrim(concat_ws(' ',p.given_name,p.family_name))),
      r.requested_at,r.ended_at,r.duration_ms,r.size_bytes,r.expires_at,r.failure,r.mode,
      COALESCE(NULLIF(btrim(h.preferred_name),''),btrim(concat_ws(' ',h.given_name,h.family_name)))
    FROM public.native_meeting_recordings r
    JOIN public.persons p ON p.id=r.started_by
    LEFT JOIN public.persons h ON h.id=r.recorded_person_id
   WHERE r.calendar_event_id=v_access.calendar_event_id
   ORDER BY r.requested_at DESC,r.id
   LIMIT 100;
END $$;

-- A recorder downloads an available recording: the stored file's key, for a
-- short-lived signed address.
CREATE FUNCTION becomuna_auth.authorize_meeting_recording_download(
  p_session uuid,p_digest text,p_kind text,p_subject uuid,
  p_organization uuid,p_operation uuid,p_site uuid,p_recording uuid
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_access record;
  v_key text;
BEGIN
  SELECT * INTO STRICT v_access FROM becomuna_auth.require_native_recording_access(
    p_session,p_digest,p_kind,p_subject,p_organization,p_operation,p_site,true);
  SELECT r.object_key INTO v_key FROM public.native_meeting_recordings r
   WHERE r.id=p_recording AND r.calendar_event_id=v_access.calendar_event_id
     AND r.state='available' AND r.expires_at>clock_timestamp();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_access.actor_id,p_session,'meeting.native.recording.downloaded','calendar_event',
      v_access.calendar_event_id,clock_timestamp(),jsonb_build_object('recordingId',p_recording,'kind',p_kind));
  RETURN v_key;
END $$;

-- What the realtime worker must do for one provider connection:
--  * check: a recording the provider is still making or finishing;
--  * stop: a recording whose meeting is over (video removed, room closed,
--    event cancelled, or 30 minutes past its end);
--  * delete: an available recording that has expired.
-- A start never confirmed within two minutes fails here. A lease lasts 30
-- seconds; a recording is checked at most every 15 seconds, and stops being
-- followed after 200 attempts.
CREATE FUNCTION becomuna_auth.claim_native_meeting_recordings(
  p_provider_connection uuid,p_limit integer
) RETURNS TABLE(recording_id uuid,action text,egress_id text,object_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_provider_connection IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid native meeting recording claim' USING ERRCODE='22023';
  END IF;
  UPDATE public.native_meeting_recordings r SET state='failed',failure='The recording did not start.'
   WHERE r.provider_connection_id=p_provider_connection AND r.state='starting'
     AND r.requested_at < v_now - interval '2 minutes';

  RETURN QUERY
  WITH due AS (
    SELECT r.id,
      CASE
        WHEN r.state='available' THEN 'delete'
        WHEN r.state='recording' AND (mr.closed_at IS NOT NULL OR a.detached_at IS NOT NULL
          OR ce.state='cancelled' OR ce.ends_at < v_now - interval '30 minutes') THEN 'stop'
        ELSE 'check' END AS action
      FROM public.native_meeting_recordings r
      JOIN public.native_meeting_room_instances mr ON mr.id=r.room_instance_id
      JOIN public.event_virtual_meetings a ON a.id=mr.association_id
      JOIN public.calendar_events ce ON ce.id=r.calendar_event_id
     WHERE r.provider_connection_id=p_provider_connection
       AND (r.leased_until IS NULL OR r.leased_until <= v_now)
       AND r.attempts < 200
       AND ((r.state IN ('recording','stopping'))
         OR (r.state='available' AND r.expires_at <= v_now))
     ORDER BY r.requested_at,r.id
     LIMIT p_limit
     FOR UPDATE OF r SKIP LOCKED)
  UPDATE public.native_meeting_recordings r
     SET leased_until=v_now + interval '30 seconds',attempts=r.attempts+1
    FROM due
   WHERE r.id=due.id
  RETURNING r.id,due.action,r.egress_id,r.object_key;
END $$;

-- What the worker found at the provider, or did:
--  * active: still recording (recording_started_at may be set);
--  * stopping: the worker asked the provider to stop;
--  * complete: the file is stored, with its size and duration; it is kept
--    90 days from when it ended;
--  * failed: the provider could not record or store it;
--  * deleted: the expired file was deleted from storage.
-- The next check of a recording that is still going waits 15 seconds.
CREATE FUNCTION becomuna_auth.complete_native_meeting_recording(
  p_provider_connection uuid,p_recording uuid,p_outcome text,
  p_started_at timestamptz,p_ended_at timestamptz,p_size bigint,p_duration_ms bigint,p_failure text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_state text;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('active','stopping','complete','failed','deleted') THEN
    RAISE EXCEPTION 'Invalid native meeting recording outcome' USING ERRCODE='22023';
  END IF;
  SELECT r.state INTO v_state FROM public.native_meeting_recordings r
   WHERE r.id=p_recording AND r.provider_connection_id=p_provider_connection FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid native meeting recording' USING ERRCODE='22023';
  END IF;
  IF p_outcome='deleted' THEN
    IF v_state<>'available' THEN
      RAISE EXCEPTION 'Invalid native meeting recording outcome' USING ERRCODE='22023';
    END IF;
    UPDATE public.native_meeting_recordings SET state='expired',deleted_at=v_now,leased_until=NULL
     WHERE id=p_recording;
    RETURN 'expired';
  END IF;
  IF v_state NOT IN ('recording','stopping') THEN
    -- A finished recording stays as it is; a repeated report is harmless.
    RETURN v_state;
  END IF;
  IF p_outcome='active' THEN
    UPDATE public.native_meeting_recordings
       SET recording_started_at=coalesce(recording_started_at,p_started_at),
           leased_until=v_now + interval '15 seconds'
     WHERE id=p_recording;
    RETURN v_state;
  ELSIF p_outcome='stopping' THEN
    UPDATE public.native_meeting_recordings SET state='stopping',leased_until=v_now + interval '15 seconds'
     WHERE id=p_recording;
    RETURN 'stopping';
  ELSIF p_outcome='complete' THEN
    UPDATE public.native_meeting_recordings
       SET state='available',recording_started_at=coalesce(recording_started_at,p_started_at),
           ended_at=coalesce(p_ended_at,v_now),size_bytes=p_size,duration_ms=p_duration_ms,
           expires_at=coalesce(p_ended_at,v_now) + interval '90 days',leased_until=NULL,attempts=0
     WHERE id=p_recording;
    RETURN 'available';
  END IF;
  UPDATE public.native_meeting_recordings
     SET state='failed',ended_at=coalesce(p_ended_at,v_now),
         failure=coalesce(nullif(left(btrim(coalesce(p_failure,'')),200),''),'The recording failed.'),
         leased_until=NULL
   WHERE id=p_recording;
  RETURN 'failed';
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.native_recording_access(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.native_recording_open_room(uuid),
  becomuna_auth.require_native_recording_access(uuid,text,text,uuid,uuid,uuid,uuid,boolean),
  becomuna_auth.organization_event_meeting_host(uuid)
  FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_meeting_host_of(uuid),
  becomuna_auth.set_organization_event_meeting_host(uuid,text,uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_event_meeting_host_of(uuid),
  becomuna_auth.set_organization_event_meeting_host(uuid,text,uuid,uuid)
  TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.begin_meeting_recording(uuid,text,text,uuid,uuid,uuid,uuid,uuid,text),
  becomuna_auth.confirm_meeting_recording(uuid,text,uuid,text),
  becomuna_auth.stop_meeting_recording(uuid,text,text,uuid,uuid,uuid,uuid),
  becomuna_auth.meeting_recording_state(uuid,text,text,uuid,uuid,uuid,uuid),
  becomuna_auth.meeting_recordings(uuid,text,text,uuid,uuid,uuid,uuid),
  becomuna_auth.authorize_meeting_recording_download(uuid,text,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.claim_native_meeting_recordings(uuid,integer),
  becomuna_auth.complete_native_meeting_recording(uuid,uuid,text,timestamptz,timestamptz,bigint,bigint,text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_meeting_recording(uuid,text,text,uuid,uuid,uuid,uuid,uuid,text),
  becomuna_auth.confirm_meeting_recording(uuid,text,uuid,text),
  becomuna_auth.stop_meeting_recording(uuid,text,text,uuid,uuid,uuid,uuid),
  becomuna_auth.meeting_recording_state(uuid,text,text,uuid,uuid,uuid,uuid),
  becomuna_auth.meeting_recordings(uuid,text,text,uuid,uuid,uuid,uuid),
  becomuna_auth.authorize_meeting_recording_download(uuid,text,text,uuid,uuid,uuid,uuid,uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_native_meeting_recordings(uuid,integer),
  becomuna_auth.complete_native_meeting_recording(uuid,uuid,text,timestamptz,timestamptz,bigint,bigint,text)
  TO becomuna_realtime_worker;
