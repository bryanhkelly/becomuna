-- 0319-video-for-everyone: online video is part of every organization.
--
-- 1. An organization no longer turns online video on. It has it unless a
--    manager turned it off, which still closes its rooms and is still undone by
--    the same manager command. A class session, event, appointment or study
--    group therefore offers video when the organization has no revoked account
--    record.
-- 2. The account record that rooms and usage hang on is made with the first
--    meeting that needs it, for the person who adds that meeting. Nobody can
--    call that helper: only the four commands that add video do, after their
--    own checks.
-- Replaces nine functions and adds two. Adds no table and changes no stored row.

CREATE FUNCTION becomuna_auth.native_media_available(p_owner uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_owner AND o.status='active')
    AND NOT EXISTS(SELECT 1 FROM public.provider_connections pc
      WHERE pc.owner_id=p_owner AND pc.provider='native'
        AND pc.account_key='livekit-hosted' AND pc.state<>'active');
$$;
REVOKE ALL ON FUNCTION becomuna_auth.native_media_available(uuid) FROM PUBLIC,becomuna_app;

-- The organization's account record, or null when it turned video off.
CREATE FUNCTION becomuna_auth.native_media_account(p_owner uuid,p_actor uuid)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_connection uuid;
BEGIN
  IF NOT becomuna_auth.native_media_available(p_owner) THEN RETURN NULL; END IF;
  INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
    VALUES(gen_random_uuid(),p_owner,'native','livekit-hosted','hosting:livekit','active','["media"]',p_actor,clock_timestamp())
    ON CONFLICT (owner_id,provider,account_key) DO NOTHING;
  SELECT pc.id INTO v_connection FROM public.provider_connections pc
    WHERE pc.owner_id=p_owner AND pc.provider='native'
      AND pc.account_key='livekit-hosted' AND pc.state='active'
    FOR SHARE;
  RETURN v_connection;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.native_media_account(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.provision_class_session_native_meeting(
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
  v_connection := becomuna_auth.native_media_account(p_organization,v_actor);
  IF v_connection IS NULL THEN
    RAISE EXCEPTION 'Online video is turned off' USING ERRCODE='check_violation';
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

CREATE OR REPLACE FUNCTION becomuna_auth.class_session_meeting_status(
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
    becomuna_auth.native_media_available(p_organization);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.provision_organization_event_native_meeting(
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
  v_connection := becomuna_auth.native_media_account(v_lock.organization_id,v_lock.actor_id);
  IF v_connection IS NULL THEN
    RAISE EXCEPTION 'Online video is turned off' USING ERRCODE='check_violation';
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

CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_meeting_status(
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
    becomuna_auth.native_media_available(v_scope.organization_id),
    v_scope.starts_at,v_scope.ends_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_meeting_state(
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
    becomuna_auth.native_media_available(v_access.organization_id),
    v_access.starts_at,v_access.ends_at,v_access.admission_required,
    CASE WHEN v_access.organizer THEN 'admitted' ELSE COALESCE(v_access.admission,'none') END,
    CASE WHEN v_access.organizer OR v_access.presenter THEN 'presenter' ELSE 'participant' END;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.provision_appointment_native_meeting(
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
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_appointment_media(p_session,p_digest,p_event);
  IF v_lock.event_state<>'scheduled' OR v_lock.ends_at<=v_now THEN
    RAISE EXCEPTION 'appointment is closed' USING ERRCODE='check_violation';
  END IF;
  v_connection := becomuna_auth.native_media_account(v_lock.organization_id,v_lock.actor_id);
  IF v_connection IS NULL THEN
    RAISE EXCEPTION 'Online video is turned off' USING ERRCODE='check_violation';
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
    UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_current.id;
  END IF;
  SELECT r.id INTO v_resource FROM public.external_resources r
    WHERE r.owner_id=v_lock.organization_id AND r.provider='native' AND r.resource_kind='meeting'
      AND r.external_key='appointment:'||p_event;
  IF NOT FOUND THEN
    v_resource := gen_random_uuid();
    INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,connection_id,created_by,state)
      VALUES(v_resource,v_lock.organization_id,'native','meeting','appointment:'||p_event,v_connection,v_lock.actor_id,'active');
    v_version := gen_random_uuid();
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
      jsonb_build_object('associationId',v_association,'meetingId',v_meeting,'resourceId',v_resource,
        'appointment',true));
  RETURN v_association;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.appointment_meeting_state(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(organization_id uuid,meeting_kind text,can_join boolean,
  can_manage boolean,native_available boolean,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_access record;
  v_kind text := 'none';
  v_available boolean;
BEGIN
  SELECT * INTO v_access FROM becomuna_auth.appointment_meeting_access(v_actor,p_event);
  IF NOT FOUND OR NOT (v_access.owner OR v_access.attendee) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.appointment_current_native_meeting(v_access.calendar_event_id,v_access.organization_id)) THEN
    v_kind := 'native';
  ELSIF EXISTS(SELECT 1 FROM public.event_virtual_meetings a
      WHERE a.event_id=v_access.calendar_event_id AND a.detached_at IS NULL) THEN
    v_kind := 'external';
  END IF;
  v_available := becomuna_auth.native_media_available(v_access.organization_id);
  RETURN QUERY SELECT v_access.organization_id,v_kind,
    v_kind='native' AND v_access.event_state='scheduled'
      AND v_access.starts_at-interval '15 minutes'<=v_now AND v_access.ends_at>v_now,
    v_access.owner AND v_access.event_state='scheduled' AND v_access.ends_at>v_now,
    v_available,v_access.starts_at,v_access.ends_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.study_group_session_meeting_state(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS TABLE(organization_id uuid,meeting_kind text,can_join boolean,
  can_manage boolean,native_available boolean,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_access record; v_now timestamptz := clock_timestamp(); v_kind text := 'none';
BEGIN
  SELECT * INTO STRICT v_access FROM becomuna_auth.study_group_session_meeting_access(
    p_session,p_digest,p_class,p_group,p_occurrence);
  IF EXISTS(SELECT 1 FROM becomuna_auth.appointment_current_native_meeting(v_access.calendar_event_id,v_access.organization_id)) THEN
    v_kind := 'native';
  ELSIF EXISTS(SELECT 1 FROM public.event_virtual_meetings a
      WHERE a.event_id=v_access.calendar_event_id AND a.detached_at IS NULL) THEN
    v_kind := 'external';
  END IF;
  RETURN QUERY SELECT v_access.organization_id,v_kind,
    v_kind='native' AND v_access.group_active AND v_access.event_state='scheduled'
      AND v_access.starts_at-interval '15 minutes'<=v_now AND v_access.ends_at>v_now,
    v_access.manager AND v_access.group_active AND v_access.event_state='scheduled' AND v_access.ends_at>v_now,
    becomuna_auth.native_media_available(v_access.organization_id),
    v_access.starts_at,v_access.ends_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.provision_study_group_session_native_meeting(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_connection uuid;
  v_current record;
  v_key text;
  v_resource uuid;
  v_version uuid;
  v_meeting uuid;
  v_association uuid := gen_random_uuid();
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_study_group_session_media(
    p_session,p_digest,p_class,p_group,p_occurrence);
  IF NOT v_lock.is_open THEN
    RAISE EXCEPTION 'study group session is closed' USING ERRCODE='check_violation';
  END IF;
  v_connection := becomuna_auth.native_media_account(v_lock.organization_id,v_lock.actor_id);
  IF v_connection IS NULL THEN
    RAISE EXCEPTION 'Online video is turned off' USING ERRCODE='check_violation';
  END IF;
  SELECT a.id,r.provider,r.owner_id,mr.closed_at AS room_closed_at INTO v_current
    FROM public.event_virtual_meetings a JOIN public.external_resources r ON r.id=a.resource_id
    LEFT JOIN public.native_meeting_room_instances mr ON mr.association_id=a.id
    WHERE a.event_id=v_lock.calendar_event_id AND a.detached_at IS NULL
    FOR UPDATE OF a;
  IF FOUND THEN
    IF v_current.provider<>'native' OR v_current.owner_id<>v_lock.organization_id THEN
      RAISE EXCEPTION 'Another meeting is attached' USING ERRCODE='23505';
    END IF;
    IF v_current.room_closed_at IS NULL THEN RETURN v_current.id; END IF;
    UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_current.id;
  END IF;
  v_key := 'study-group-session:'||p_occurrence;
  SELECT r.id INTO v_resource FROM public.external_resources r
    WHERE r.owner_id=v_lock.organization_id AND r.provider='native' AND r.resource_kind='meeting'
      AND r.external_key=v_key;
  IF NOT FOUND THEN
    v_resource := gen_random_uuid();
    INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,connection_id,created_by,state)
      VALUES(v_resource,v_lock.organization_id,'native','meeting',v_key,v_connection,v_lock.actor_id,'active');
    v_version := gen_random_uuid();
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
    VALUES(v_association,v_lock.calendar_event_id,v_meeting,v_resource,v_version,v_lock.organization_id,v_lock.actor_id,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.provisioned','calendar_event',v_lock.calendar_event_id,v_now,
      jsonb_build_object('associationId',v_association,'meetingId',v_meeting,'resourceId',v_resource,
        'studyGroupId',p_group));
  RETURN v_association;
END $$;
