-- 0164-organization-event-video (WS-REALTIME).
-- Becomuna-hosted video for organization events, reusing the 0132 native
-- media room instances, connection intents, provider observations and the
-- organization's single hosted account. One current meeting per calendar
-- event still holds. A provider join is not event attendance.
--
-- Organizers are people who organize events in the event's operation
-- (organization_event_authorized). They add or remove the video of a
-- scheduled event that has not ended, draft or published, and join as
-- presenters. Invitees who have not declined and registered people join a
-- published event as participants. Anyone joins from 15 minutes before the
-- event starts until it ends. Every command takes the calendar event id and,
-- like the event's meeting link, needs no workspace selection.
-- No table is added and no existing function changes.

-- The organization event behind a calendar event, with its owning operation
-- and organization. Absent for appointments, Class Sessions and unknown ids.
CREATE FUNCTION becomuna_auth.organization_event_media_scope(p_event uuid)
RETURNS TABLE(calendar_event_id uuid,interest_event_id uuid,operation_id uuid,
  organization_id uuid,event_state text,publication_state text,
  starts_at timestamptz,ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,i.id,op.id,op.operator_id,e.state,i.publication_state,e.starts_at,e.ends_at
  FROM public.calendar_events e
  JOIN public.interest_events i ON i.event_id=e.id
  JOIN public.calendars c ON c.id=e.calendar_id AND c.owner_person_id IS NULL
  JOIN public.operations op ON op.id=c.operation_id AND op.status='active'
  JOIN public.organizations org ON org.id=op.operator_id AND org.status='active'
  WHERE e.id=p_event AND e.kind='community_event'
  ORDER BY i.id
  LIMIT 1
$$;

-- An invitee who has not declined, or a registered person, of a published
-- event: the same people who receive the event's notices and meeting link.
CREATE FUNCTION becomuna_auth.organization_event_media_attendee(
  p_actor uuid,p_event uuid,p_interest uuid,p_organization uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
      SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=p_event AND cp.person_id=p_actor AND cp.role='invitee'
        AND cp.response_state IS DISTINCT FROM 'declined')
    OR EXISTS(
      SELECT 1 FROM public.interest_event_registrations r
      JOIN public.prospects pr ON pr.id=r.prospect_id
      WHERE r.event_id=p_interest AND r.state='registered'
        AND pr.person_id=p_actor AND pr.owner_id=p_organization)
$$;

-- Who may join now, and the event's current native meeting. Raises
-- insufficient_privilege ('Meeting unavailable') for everyone else.
CREATE FUNCTION becomuna_auth.resolve_organization_event_meeting_eligibility(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(association_id uuid,meeting_id uuid,owner_id uuid,
  connection_id uuid,actor_id uuid,participation text,consumer_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_scope record;
  v_organizer boolean;
  v_attendee boolean := false;
  v_meeting record;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.organization_event_media_scope(p_event);
  IF NOT FOUND OR v_scope.event_state<>'scheduled'
    OR v_scope.starts_at-interval '15 minutes'>v_now OR v_scope.ends_at<=v_now THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  v_organizer := becomuna_auth.organization_event_authorized(v_scope.operation_id);
  IF NOT COALESCE(v_organizer,false) AND v_scope.publication_state='published' THEN
    v_attendee := becomuna_auth.organization_event_media_attendee(
      v_actor,v_scope.calendar_event_id,v_scope.interest_event_id,v_scope.organization_id);
  END IF;
  IF NOT COALESCE(v_organizer,false) AND NOT COALESCE(v_attendee,false) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT a.id AS association_id,m.id AS meeting_id,r.owner_id,r.connection_id
    INTO v_meeting
    FROM public.event_virtual_meetings a
    JOIN public.virtual_meetings m ON m.id=a.meeting_id AND m.resource_id=a.resource_id
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.external_resource_versions v ON v.id=a.resource_version_id AND v.resource_id=r.id
    JOIN public.provider_connections pc ON pc.id=r.connection_id AND pc.owner_id=r.owner_id
    WHERE a.event_id=v_scope.calendar_event_id AND a.consumer_id=v_scope.organization_id
      AND a.detached_at IS NULL AND a.grant_id IS NULL
      AND m.state='active' AND r.state='active' AND r.resource_kind='meeting'
      AND r.provider='native' AND r.owner_id=v_scope.organization_id
      AND pc.provider='native' AND pc.state='active'
      AND v.resolution_state IN ('recognized','resolved','restricted');
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT v_meeting.association_id,v_meeting.meeting_id,v_meeting.owner_id,
    v_meeting.connection_id,v_actor,
    CASE WHEN COALESCE(v_organizer,false) THEN 'presenter' ELSE 'participant' END,
    v_scope.organization_id;
END $$;

-- Room and connection intent, as authorize_native_class_session_media_join:
-- only ids and a retry key enter, the room is unique per association, and a
-- replay rechecks current eligibility before reusing its connection.
CREATE FUNCTION becomuna_auth.authorize_native_organization_event_media_join(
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
    FROM becomuna_auth.resolve_organization_event_meeting_eligibility(p_session,p_digest,p_event);
  INSERT INTO public.native_meeting_room_instances(id,association_id,owner_id,provider_connection_id,provider_room_name)
    VALUES(v_room_id,target.association_id,target.owner_id,target.connection_id,
      becomuna_auth.native_media_room_name(target.owner_id,v_room_id))
    ON CONFLICT (association_id) DO NOTHING;
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances mr
    WHERE mr.association_id=target.association_id FOR UPDATE;
  SELECT * INTO STRICT target
    FROM becomuna_auth.resolve_organization_event_meeting_eligibility(p_session,p_digest,p_event);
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

-- Lock the organization event for a video change by one of its organizers.
CREATE FUNCTION becomuna_auth.lock_organization_event_media(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(actor_id uuid,organization_id uuid,event_state text,ends_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_scope record;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.organization_event_media_scope(p_event);
  IF NOT FOUND OR NOT COALESCE(becomuna_auth.organization_event_authorized(v_scope.operation_id),false) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.interest_events i WHERE i.id=v_scope.interest_event_id FOR UPDATE;
  PERFORM 1 FROM public.calendar_events e WHERE e.id=v_scope.calendar_event_id FOR UPDATE;
  RETURN QUERY SELECT v_actor,v_scope.organization_id,e.state,e.ends_at
    FROM public.calendar_events e WHERE e.id=v_scope.calendar_event_id;
END $$;

-- Give the event native video. Reuses the event's native meeting resource
-- after a detachment; refuses while another meeting is attached.
CREATE FUNCTION becomuna_auth.provision_organization_event_native_meeting(
  p_session uuid,p_digest text,p_event uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_connection uuid;
  v_current record;
  v_resource uuid;
  v_version uuid;
  v_meeting uuid;
  v_association uuid := gen_random_uuid();
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_media(p_session,p_digest,p_event);
  IF v_lock.event_state<>'scheduled' OR v_lock.ends_at<=v_now THEN
    RAISE EXCEPTION 'organization event is closed' USING ERRCODE='check_violation';
  END IF;
  SELECT pc.id INTO v_connection FROM public.provider_connections pc
    WHERE pc.owner_id=v_lock.organization_id AND pc.provider='native' AND pc.state='active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Native media is not activated' USING ERRCODE='check_violation';
  END IF;
  SELECT a.id,r.provider,r.owner_id,mr.closed_at AS room_closed_at INTO v_current
    FROM public.event_virtual_meetings a JOIN public.external_resources r ON r.id=a.resource_id
    LEFT JOIN public.native_meeting_room_instances mr ON mr.association_id=a.id
    WHERE a.event_id=p_event AND a.detached_at IS NULL
    FOR UPDATE OF a;
  IF FOUND THEN
    IF v_current.provider<>'native' OR v_current.owner_id<>v_lock.organization_id THEN
      RAISE EXCEPTION 'Another meeting is attached' USING ERRCODE='23505';
    END IF;
    IF v_current.room_closed_at IS NULL THEN
      RETURN v_current.id;
    END IF;
    -- Its room was closed by an account revocation: a new association gets
    -- a new room for the same meeting resource.
    UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_current.id;
  END IF;
  SELECT r.id INTO v_resource FROM public.external_resources r
    WHERE r.owner_id=v_lock.organization_id AND r.provider='native' AND r.resource_kind='meeting'
      AND r.external_key='event:'||p_event;
  IF NOT FOUND THEN
    v_resource := gen_random_uuid();
    INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,connection_id,created_by,state)
      VALUES(v_resource,v_lock.organization_id,'native','meeting','event:'||p_event,v_connection,v_lock.actor_id,'active');
    v_version := gen_random_uuid();
    -- A reserved, non-routable reference: native rooms are joined only
    -- through the authorized media command, never by link.
    INSERT INTO public.external_resource_versions(id,resource_id,revision,canonical_url,resolution_state,access_kind,resolved_by,resolved_at)
      VALUES(v_version,v_resource,1,'https://native-media.invalid/meetings/'||v_resource,'resolved','restricted',v_lock.actor_id,v_now);
    v_meeting := gen_random_uuid();
    INSERT INTO public.virtual_meetings(id,owner_id,resource_id,state,created_by)
      VALUES(v_meeting,v_lock.organization_id,v_resource,'active',v_lock.actor_id);
  ELSE
    UPDATE public.external_resources SET connection_id=v_connection,state='active' WHERE id=v_resource;
    SELECT v.id INTO STRICT v_version FROM public.external_resource_versions v
      WHERE v.resource_id=v_resource ORDER BY v.revision DESC LIMIT 1;
    SELECT m.id INTO STRICT v_meeting FROM public.virtual_meetings m WHERE m.resource_id=v_resource;
    UPDATE public.virtual_meetings SET state='active' WHERE id=v_meeting;
  END IF;
  INSERT INTO public.event_virtual_meetings(id,event_id,meeting_id,resource_id,resource_version_id,consumer_id,attached_by,attached_at)
    VALUES(v_association,p_event,v_meeting,v_resource,v_version,v_lock.organization_id,v_lock.actor_id,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.provisioned','calendar_event',p_event,v_now,
      jsonb_build_object('associationId',v_association,'meetingId',v_meeting,'resourceId',v_resource));
  RETURN v_association;
END $$;

-- Remove the event's native video: the room closes and every connection
-- intent is revoked. Evidence and audit are kept.
CREATE FUNCTION becomuna_auth.detach_organization_event_native_meeting(
  p_session uuid,p_digest text,p_event uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_association uuid;
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_organization_event_media(p_session,p_digest,p_event);
  SELECT a.id INTO v_association
    FROM public.event_virtual_meetings a
    JOIN public.external_resources r ON r.id=a.resource_id AND r.provider='native' AND r.owner_id=v_lock.organization_id
    WHERE a.event_id=p_event AND a.detached_at IS NULL
    FOR UPDATE OF a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_association;
  UPDATE public.native_meeting_connections mc SET revoked_at=v_now
    FROM public.native_meeting_room_instances mr
    WHERE mr.id=mc.room_instance_id AND mr.association_id=v_association AND mc.revoked_at IS NULL;
  UPDATE public.native_meeting_room_instances SET closed_at=v_now
    WHERE association_id=v_association AND closed_at IS NULL;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.detached','calendar_event',p_event,v_now,
      jsonb_build_object('associationId',v_association));
  RETURN v_association;
END $$;

-- What the actor may do with the event's video now. Organizers, and the
-- invitees and registered people of a published event, read it; to anyone
-- else the event does not exist.
CREATE FUNCTION becomuna_auth.organization_event_meeting_status(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(organization_id uuid,meeting_kind text,can_join boolean,
  can_manage boolean,native_available boolean,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_scope record;
  v_manage boolean;
  v_provider text;
  v_join boolean := false;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.organization_event_media_scope(p_event);
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  v_manage := COALESCE(becomuna_auth.organization_event_authorized(v_scope.operation_id),false);
  IF NOT v_manage AND NOT (v_scope.publication_state='published'
    AND becomuna_auth.organization_event_media_attendee(
      v_actor,v_scope.calendar_event_id,v_scope.interest_event_id,v_scope.organization_id)) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT r.provider INTO v_provider
    FROM public.event_virtual_meetings a
    JOIN public.external_resources r ON r.id=a.resource_id
    WHERE a.event_id=v_scope.calendar_event_id AND a.detached_at IS NULL
    ORDER BY a.attached_at DESC LIMIT 1;
  IF v_provider='native' THEN
    BEGIN
      PERFORM 1 FROM becomuna_auth.resolve_organization_event_meeting_eligibility(p_session,p_digest,p_event);
      v_join := FOUND;
    EXCEPTION WHEN insufficient_privilege THEN v_join := false;
    END;
  END IF;
  RETURN QUERY SELECT v_scope.organization_id,
    CASE WHEN v_provider IS NULL THEN 'none' WHEN v_provider='native' THEN 'native' ELSE 'external' END,
    v_join,
    v_manage AND v_scope.event_state='scheduled' AND v_scope.ends_at>clock_timestamp(),
    EXISTS(SELECT 1 FROM public.provider_connections pc
      WHERE pc.owner_id=v_scope.organization_id AND pc.provider='native' AND pc.state='active'),
    v_scope.starts_at,v_scope.ends_at;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.organization_event_media_scope(uuid),
  becomuna_auth.organization_event_media_attendee(uuid,uuid,uuid,uuid),
  becomuna_auth.resolve_organization_event_meeting_eligibility(uuid,text,uuid),
  becomuna_auth.lock_organization_event_media(uuid,text,uuid)
  FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.authorize_native_organization_event_media_join(uuid,text,uuid,uuid),
  becomuna_auth.provision_organization_event_native_meeting(uuid,text,uuid),
  becomuna_auth.detach_organization_event_native_meeting(uuid,text,uuid),
  becomuna_auth.organization_event_meeting_status(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_native_organization_event_media_join(uuid,text,uuid,uuid),
  becomuna_auth.provision_organization_event_native_meeting(uuid,text,uuid),
  becomuna_auth.detach_organization_event_native_meeting(uuid,text,uuid),
  becomuna_auth.organization_event_meeting_status(uuid,text,uuid) TO becomuna_app;
