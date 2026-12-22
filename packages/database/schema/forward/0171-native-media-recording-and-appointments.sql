-- 0171-native-media-recording-and-appointments (WS-REALTIME).
-- Becomuna-hosted video for a person's appointment, and which calendar
-- entries have it.
--
-- An appointment is an event on a person's own calendar. Its owner adds or
-- removes video on a scheduled appointment that has not ended and joins as
-- presenter; invitees who have not declined join as participants, from 15
-- minutes before it starts until it ends. The room is hosted on the
-- activated account of the organization the person's calendar belongs to,
-- and counts toward that organization's usage (0170). Removing the video or
-- cancelling the appointment ends the room at LiveKit (0168), as for events.
--
-- my_calendar_online_meetings tells a person which of the calendar entries
-- they were given have Becomuna-hosted video they may join, so calendar
-- lists can mark them and offer to join. It answers only for organization
-- events (organizers and attendees, as 0169 decides) and appointments
-- (owner and invitees who have not declined).
--
-- Calendar reminders and organization event invitations say when the event
-- has Becomuna-hosted video, with an "online" flag in their payload; nothing
-- else in them changes, and readers ignore keys they do not know.
--
-- Recording is not part of this migration. No table is added, so it may be
-- applied before the API release.

-- The appointment behind a calendar event: an event on a person's calendar,
-- with the organization that hosts its video.
CREATE FUNCTION becomuna_auth.appointment_meeting_scope(p_event uuid)
RETURNS TABLE(calendar_event_id uuid,owner_person_id uuid,organization_id uuid,
  event_state text,starts_at timestamptz,ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,c.owner_person_id,op.operator_id,e.state,e.starts_at,e.ends_at
    FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    JOIN public.operations op ON op.id=c.operation_id
   WHERE e.id=p_event AND c.owner_person_id IS NOT NULL
$$;

-- The owner manages and presents; an invitee who has not declined attends.
CREATE FUNCTION becomuna_auth.appointment_meeting_access(p_actor uuid,p_event uuid)
RETURNS TABLE(calendar_event_id uuid,organization_id uuid,event_state text,
  starts_at timestamptz,ends_at timestamptz,owner boolean,attendee boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.calendar_event_id,s.organization_id,s.event_state,s.starts_at,s.ends_at,
    s.owner_person_id=p_actor,
    EXISTS(SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=s.calendar_event_id AND cp.person_id=p_actor
        AND cp.role='invitee' AND cp.response_state<>'declined')
  FROM becomuna_auth.appointment_meeting_scope(p_event) s
$$;

-- The appointment's current native meeting on its organization's active
-- hosted account, if any.
CREATE FUNCTION becomuna_auth.appointment_current_native_meeting(p_event uuid,p_organization uuid)
RETURNS TABLE(association_id uuid,meeting_id uuid,owner_id uuid,connection_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id,m.id,r.owner_id,r.connection_id
    FROM public.event_virtual_meetings a
    JOIN public.virtual_meetings m ON m.id=a.meeting_id AND m.resource_id=a.resource_id
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.external_resource_versions v ON v.id=a.resource_version_id AND v.resource_id=r.id
    JOIN public.provider_connections pc ON pc.id=r.connection_id AND pc.owner_id=r.owner_id
   WHERE a.event_id=p_event AND a.consumer_id=p_organization
     AND a.detached_at IS NULL AND a.grant_id IS NULL
     AND m.state='active' AND r.state='active' AND r.resource_kind='meeting'
     AND r.provider='native' AND r.owner_id=p_organization
     AND pc.provider='native' AND pc.state='active'
     AND v.resolution_state IN ('recognized','resolved','restricted')
$$;

-- Who may join now, as organization_event_meeting_admission_eligibility.
CREATE FUNCTION becomuna_auth.appointment_meeting_eligibility(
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
  SELECT * INTO v_access FROM becomuna_auth.appointment_meeting_access(v_actor,p_event);
  IF NOT FOUND OR NOT (v_access.owner OR v_access.attendee)
    OR v_access.event_state<>'scheduled'
    OR v_access.starts_at-interval '15 minutes'>v_now OR v_access.ends_at<=v_now THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_meeting
    FROM becomuna_auth.appointment_current_native_meeting(v_access.calendar_event_id,v_access.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT v_meeting.association_id,v_meeting.meeting_id,v_meeting.owner_id,
    v_meeting.connection_id,v_actor,
    CASE WHEN v_access.owner THEN 'presenter' ELSE 'participant' END,
    v_access.organization_id;
END $$;

-- Room and connection intent, as authorize_native_organization_event_media_join.
CREATE FUNCTION becomuna_auth.authorize_appointment_meeting_join(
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
  SELECT * INTO STRICT target FROM becomuna_auth.appointment_meeting_eligibility(p_session,p_digest,p_event);
  INSERT INTO public.native_meeting_room_instances(id,association_id,owner_id,provider_connection_id,provider_room_name)
    VALUES(v_room_id,target.association_id,target.owner_id,target.connection_id,
      becomuna_auth.native_media_room_name(target.owner_id,v_room_id))
    ON CONFLICT (association_id) DO NOTHING;
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances mr
    WHERE mr.association_id=target.association_id FOR UPDATE;
  SELECT * INTO STRICT target FROM becomuna_auth.appointment_meeting_eligibility(p_session,p_digest,p_event);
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

-- Lock the appointment for a video change by its owner.
CREATE FUNCTION becomuna_auth.lock_appointment_media(p_session uuid,p_digest text,p_event uuid)
RETURNS TABLE(actor_id uuid,calendar_event_id uuid,organization_id uuid,
  event_state text,ends_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_access record;
BEGIN
  PERFORM 1 FROM public.calendar_events e WHERE e.id=p_event FOR UPDATE;
  SELECT * INTO v_access FROM becomuna_auth.appointment_meeting_access(v_actor,p_event);
  IF NOT FOUND OR NOT v_access.owner THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT v_actor,v_access.calendar_event_id,v_access.organization_id,
    v_access.event_state,v_access.ends_at;
END $$;

-- Give the appointment native video, as provision_organization_event_native_meeting.
CREATE FUNCTION becomuna_auth.provision_appointment_native_meeting(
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

-- Remove the appointment's native video: the room closes and every
-- connection intent is revoked; 0168 ends it at the provider.
CREATE FUNCTION becomuna_auth.detach_appointment_native_meeting(
  p_session uuid,p_digest text,p_event uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_association uuid;
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_appointment_media(p_session,p_digest,p_event);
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
      jsonb_build_object('associationId',v_association,'appointment',true));
  RETURN v_association;
END $$;

-- What the actor may do with the appointment's video now. To anyone but
-- its owner and invitees who have not declined, it does not exist.
CREATE FUNCTION becomuna_auth.appointment_meeting_state(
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
  v_available := EXISTS(SELECT 1 FROM public.provider_connections pc
    WHERE pc.owner_id=v_access.organization_id AND pc.provider='native' AND pc.state='active');
  RETURN QUERY SELECT v_access.organization_id,v_kind,
    v_kind='native' AND v_access.event_state='scheduled'
      AND v_access.starts_at-interval '15 minutes'<=v_now AND v_access.ends_at>v_now,
    v_access.owner AND v_access.event_state='scheduled' AND v_access.ends_at>v_now,
    v_available,v_access.starts_at,v_access.ends_at;
END $$;

-- Which of the given calendar entries have Becomuna-hosted video the actor
-- may join (now or later): organization events by 0169's rules, and
-- appointments for their owner and invitees who have not declined.
CREATE FUNCTION becomuna_auth.my_calendar_online_meetings(
  p_session uuid,p_digest text,p_events uuid[]
) RETURNS TABLE(event_id uuid,kind text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  IF p_events IS NULL OR cardinality(p_events)>200 THEN
    RAISE EXCEPTION 'Invalid calendar entries' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
  SELECT DISTINCT e.id,'event'::text
    FROM unnest(p_events) AS e(id)
    CROSS JOIN LATERAL becomuna_auth.organization_event_meeting_access(v_actor,e.id) x
   WHERE (x.organizer OR (x.attendee AND x.admission IS DISTINCT FROM 'denied'
       AND x.admission IS DISTINCT FROM 'removed'))
     AND EXISTS(SELECT 1 FROM public.event_virtual_meetings a
       JOIN public.external_resources r ON r.id=a.resource_id
       WHERE a.event_id=e.id AND a.detached_at IS NULL AND r.provider='native'
         AND r.owner_id=x.organization_id AND r.state='active')
  UNION
  SELECT DISTINCT e.id,'appointment'::text
    FROM unnest(p_events) AS e(id)
    CROSS JOIN LATERAL becomuna_auth.appointment_meeting_access(v_actor,e.id) x
   WHERE (x.owner OR x.attendee)
     AND EXISTS(SELECT 1 FROM becomuna_auth.appointment_current_native_meeting(e.id,x.organization_id));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.appointment_meeting_scope(uuid),
  becomuna_auth.appointment_meeting_access(uuid,uuid),
  becomuna_auth.appointment_current_native_meeting(uuid,uuid),
  becomuna_auth.appointment_meeting_eligibility(uuid,text,uuid),
  becomuna_auth.lock_appointment_media(uuid,text,uuid)
  FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.authorize_appointment_meeting_join(uuid,text,uuid,uuid),
  becomuna_auth.provision_appointment_native_meeting(uuid,text,uuid),
  becomuna_auth.detach_appointment_native_meeting(uuid,text,uuid),
  becomuna_auth.appointment_meeting_state(uuid,text,uuid),
  becomuna_auth.my_calendar_online_meetings(uuid,text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_appointment_meeting_join(uuid,text,uuid,uuid),
  becomuna_auth.provision_appointment_native_meeting(uuid,text,uuid),
  becomuna_auth.detach_appointment_native_meeting(uuid,text,uuid),
  becomuna_auth.appointment_meeting_state(uuid,text,uuid),
  becomuna_auth.my_calendar_online_meetings(uuid,text,uuid[]) TO becomuna_app;

-- Whether a calendar event has a current Becomuna-hosted meeting.
CREATE FUNCTION becomuna_auth.calendar_event_has_native_video(p_event uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.event_virtual_meetings a
    JOIN public.external_resources r ON r.id=a.resource_id
    WHERE a.event_id=p_event AND a.detached_at IS NULL
      AND r.provider='native' AND r.state='active');
$$;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_event_has_native_video(uuid) FROM PUBLIC,becomuna_app;

-- 0120's reminder producer, adding "online" when the event has hosted video.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_calendar_reminders(p_limit integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_due record;
  v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  FOR v_due IN
    SELECT e.id AS event_id,e.starts_at,lead.code AS lead,lead.offset_by,
      r.person_id,r.family,r.context,r.class_id,
      md5('calendar-reminder:'||lead.code||':'||e.id::text||':'||
        extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid AS reminder_id
    FROM public.calendar_events e
    CROSS JOIN (VALUES ('P1D',interval '1 day',interval '3 hours'),
                       ('PT1H',interval '1 hour',interval '1 hour')) AS lead(code,offset_by,grace)
    CROSS JOIN LATERAL becomuna_auth.calendar_notice_recipients(e.id) r
    WHERE e.state='scheduled' AND e.starts_at>now() AND e.starts_at<=now()+interval '1 day'
      AND now()>=e.starts_at-lead.offset_by
      AND now()<e.starts_at-lead.offset_by+lead.grace
      AND (lead.code<>'P1D' OR e.starts_at>now()+interval '2 hours')
      AND (EXISTS (SELECT 1 FROM public.calendars c WHERE c.id=e.calendar_id AND c.owner_person_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.class_sessions s WHERE s.event_id=e.id AND s.state='scheduled')
        OR EXISTS (SELECT 1 FROM public.interest_events i WHERE i.event_id=e.id AND i.publication_state='published'))
      AND NOT EXISTS (SELECT 1 FROM public.scheduled_reminders sr
        WHERE sr.id=md5('calendar-reminder:'||lead.code||':'||e.id::text||':'||
          extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid)
    ORDER BY e.starts_at,e.id,r.person_id,lead.code
    LIMIT p_limit
  LOOP
    INSERT INTO public.scheduled_reminders(id,event_id,person_id,send_at,state)
    VALUES(v_due.reminder_id,v_due.event_id,v_due.person_id,v_due.starts_at-v_due.offset_by,'sent')
    ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_due.reminder_id,v_due.person_id,'reminder',jsonb_strip_nulls(jsonb_build_object(
      'source','calendar_reminder',
      'lead',v_due.lead,
      'context',v_due.context,
      'eventId',v_due.event_id::text,
      'classId',v_due.class_id::text,
      'startsAt',to_char(v_due.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',v_due.family,
      'online',CASE WHEN becomuna_auth.calendar_event_has_native_video(v_due.event_id) THEN true END)),'unread')
    ON CONFLICT(id) DO NOTHING;
    v_count:=v_count+1;
  END LOOP;
  RETURN v_count;
END $$;

-- 0120's invitation notice, adding "online" when the event has hosted video.
CREATE OR REPLACE FUNCTION becomuna_auth.notify_organization_event_invitee(p_calendar_event uuid,p_person uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_starts timestamptz; v_id uuid;
BEGIN
  SELECT e.starts_at INTO v_starts FROM public.calendar_events e
  JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
  WHERE e.id=p_calendar_event AND e.state='scheduled' AND e.ends_at>now();
  IF v_starts IS NULL OR p_person IS NOT DISTINCT FROM becomuna_auth.actor() THEN
    RETURN;
  END IF;
  v_id:=md5('calendar-invited:'||p_calendar_event::text||':'||p_person::text)::uuid;
  INSERT INTO public.notifications(id,person_id,kind,payload,state)
  VALUES(v_id,p_person,'workflow',jsonb_build_object(
    'event','calendar.event.changed',
    'change','invited',
    'context','organization_event',
    'eventId',p_calendar_event::text,
    'startsAt',to_char(v_starts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'family',false)
    ||CASE WHEN becomuna_auth.calendar_event_has_native_video(p_calendar_event)
      THEN jsonb_build_object('online',true) ELSE '{}'::jsonb END,'unread')
  ON CONFLICT(id) DO NOTHING;
END $$;
