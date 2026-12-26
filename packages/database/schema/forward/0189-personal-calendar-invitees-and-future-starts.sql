-- Personal appointments refuse a start that is no longer ahead, and the
-- organizer can add or remove an invitee after the appointment exists.
--
-- A new appointment or organization event cannot start in the past. Moving an
-- existing start is refused when the new start is no longer ahead. Correcting
-- the title or end of an appointment whose start has already passed stays
-- allowed, and an exact replay of an earlier create stays allowed.
-- releaseFirst: the API that understands the new refusal and the invite
-- commands is released before this migration is applied to primary.

CREATE OR REPLACE FUNCTION becomuna_auth.create_my_calendar_event(
  p_session uuid,p_digest text,p_operation uuid,p_event uuid,
  p_title text,p_starts timestamptz,p_ends timestamptz,p_timezone text,
  p_invitees uuid[]
) RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  calendar_id uuid;
  existing_event public.calendar_events%ROWTYPE;
  expected_invitees uuid[];
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  -- An appointment without an operation belongs to the person alone.
  IF p_operation IS NOT NULL THEN
    PERFORM becomuna_auth.require_workspace_operation(p_operation);
  END IF;
  IF p_event IS NULL OR p_title IS NULL OR btrim(p_title)='' OR length(p_title)>200
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR p_ends-p_starts>interval '366 days'
    OR p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone)
    OR cardinality(coalesce(p_invitees,'{}'::uuid[]))>25 OR actor_id=ANY(coalesce(p_invitees,'{}'::uuid[]))
    OR (SELECT count(DISTINCT invitee) FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee)<>cardinality(coalesce(p_invitees,'{}'::uuid[])) THEN
    RAISE EXCEPTION 'invalid personal calendar event' USING ERRCODE='23514';
  END IF;
  IF p_operation IS NOT NULL THEN
    PERFORM 1 FROM public.operations WHERE id=p_operation AND status='active';
    IF NOT FOUND THEN RAISE EXCEPTION 'operation not found' USING ERRCODE='02000'; END IF;
    IF NOT becomuna_auth.personal_calendar_operation_person(p_operation,actor_id) THEN
      RAISE EXCEPTION 'personal calendar organizer not found' USING ERRCODE='42501';
    END IF;
  END IF;
  IF EXISTS(
    SELECT 1
    FROM unnest(coalesce(p_invitees,'{}'::uuid[])) requested(person_id)
    WHERE NOT CASE WHEN p_operation IS NULL
      THEN becomuna_auth.calendar_colleague(requested.person_id)
      ELSE becomuna_auth.personal_calendar_operation_person(p_operation,requested.person_id) END
  ) THEN
    RAISE EXCEPTION 'personal calendar invitee not found' USING ERRCODE='02000';
  END IF;

  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO existing_event FROM public.calendar_events e WHERE e.id=p_event FOR UPDATE;
  SELECT array_agg(invitee ORDER BY invitee) INTO expected_invitees
    FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee;
  expected_invitees:=coalesce(expected_invitees,'{}'::uuid[]);

  IF existing_event.id IS NOT NULL THEN
    SELECT c.id INTO calendar_id FROM public.calendars c
      WHERE c.id=existing_event.calendar_id AND c.owner_person_id=actor_id
        AND c.operation_id IS NOT DISTINCT FROM p_operation;
    IF calendar_id IS NULL OR existing_event.title<>btrim(p_title)
      OR existing_event.starts_at<>p_starts OR existing_event.ends_at<>p_ends
      OR existing_event.state<>'scheduled' OR existing_event.kind<>'other'
      OR (SELECT c.timezone FROM public.calendars c WHERE c.id=calendar_id)<>p_timezone
      OR NOT EXISTS(SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=p_event AND cp.person_id=actor_id AND cp.role='organizer'
          AND cp.response_state='accepted')
      OR (SELECT count(*) FROM public.calendar_participants cp WHERE cp.event_id=p_event)
        <>cardinality(coalesce(p_invitees,'{}'::uuid[]))+1
      OR coalesce((SELECT array_agg(cp.person_id ORDER BY cp.person_id)
        FROM public.calendar_participants cp WHERE cp.event_id=p_event AND cp.role='invitee'),'{}'::uuid[])
        <>expected_invitees THEN
      RAISE EXCEPTION 'personal calendar event idempotency conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
    RETURN;
  END IF;
  IF p_starts<=clock_timestamp() THEN
    RAISE EXCEPTION 'personal calendar start is in the past' USING ERRCODE='23514';
  END IF;

  calendar_id:=md5('personal-calendar:'||coalesce(p_operation::text,p_timezone)||':'||actor_id::text)::uuid;
  INSERT INTO public.calendars(id,operation_id,name,timezone,owner_person_id)
  VALUES(calendar_id,p_operation,'Personal calendar',p_timezone,actor_id)
  ON CONFLICT DO NOTHING;
  SELECT c.id INTO calendar_id FROM public.calendars c
    WHERE c.owner_person_id=actor_id AND c.operation_id IS NOT DISTINCT FROM p_operation
      AND (p_operation IS NOT NULL OR c.timezone=p_timezone);
  IF calendar_id IS NULL THEN
    RAISE EXCEPTION 'personal calendar conflict' USING ERRCODE='23505';
  END IF;
  IF (SELECT c.timezone FROM public.calendars c WHERE c.id=calendar_id)<>p_timezone THEN
    RAISE EXCEPTION 'personal calendar timezone is fixed' USING ERRCODE='23514';
  END IF;

  INSERT INTO public.calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
  VALUES(p_event,calendar_id,btrim(p_title),'other',p_starts,p_ends,'scheduled');
  INSERT INTO public.calendar_participants(id,event_id,person_id,role,response_state,responded_at)
  VALUES(md5('personal-calendar-participant:'||p_event::text||':'||actor_id::text)::uuid,
    p_event,actor_id,'organizer','accepted',clock_timestamp());
  INSERT INTO public.calendar_participants(id,event_id,person_id,role,response_state)
  SELECT md5('personal-calendar-participant:'||p_event::text||':'||invitee::text)::uuid,
    p_event,invitee,'invitee','invited'
  FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(md5('personal-calendar-created:'||p_event::text)::uuid,actor_id,p_session,
    'personal_calendar.event_created','calendar_event',p_event,clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('operationId',p_operation,'inviteePersonIds',expected_invitees)));
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.change_my_calendar_event(
  p_session uuid,p_digest text,p_event uuid,
  p_expected_start timestamptz,p_expected_end timestamptz,
  p_title text,p_starts timestamptz,p_ends timestamptz
) RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_record public.calendar_events%ROWTYPE;
  times_moved boolean;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_event IS NULL OR p_expected_start IS NULL OR p_expected_end IS NULL
    OR p_title IS NULL OR btrim(p_title)='' OR length(p_title)>200
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR p_ends-p_starts>interval '366 days' THEN
    RAISE EXCEPTION 'invalid personal calendar event' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO event_record FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND c.owner_person_id=actor_id FOR UPDATE OF e;
  IF event_record.id IS NULL THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000';
  END IF;
  -- Exact replay of a change that already landed.
  IF event_record.starts_at=p_starts AND event_record.ends_at=p_ends
    AND event_record.title=btrim(p_title) AND event_record.state='scheduled' THEN
    RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
    RETURN;
  END IF;
  IF event_record.state<>'scheduled' THEN
    RAISE EXCEPTION 'personal calendar event is closed' USING ERRCODE='23514';
  END IF;
  IF event_record.starts_at<>p_expected_start OR event_record.ends_at<>p_expected_end THEN
    RAISE EXCEPTION 'personal calendar event changed' USING ERRCODE='40001';
  END IF;
  IF event_record.starts_at IS DISTINCT FROM p_starts AND p_starts<=clock_timestamp() THEN
    RAISE EXCEPTION 'personal calendar start is in the past' USING ERRCODE='23514';
  END IF;
  times_moved:=event_record.starts_at<>p_starts OR event_record.ends_at<>p_ends;
  UPDATE public.calendar_events e
    SET title=btrim(p_title),starts_at=p_starts,ends_at=p_ends
    WHERE e.id=p_event;
  IF times_moved AND p_ends>clock_timestamp() THEN
    UPDATE public.calendar_participants cp
      SET response_state='invited',responded_at=NULL
      WHERE cp.event_id=p_event AND cp.role='invitee' AND cp.response_state<>'invited';
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.event_changed',
    'calendar_event',p_event,clock_timestamp(),jsonb_build_object(
      'previous_starts_at',event_record.starts_at,'previous_ends_at',event_record.ends_at,
      'starts_at',p_starts,'ends_at',p_ends,'times_moved',times_moved));
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_organization_event(
  p_session uuid, p_digest text, p_operation uuid, p_event uuid,
  p_purpose text, p_visibility text, p_title text, p_description text,
  p_starts timestamptz, p_ends timestamptz, p_timezone text,
  p_site uuid, p_space uuid
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  cleaned_title text := btrim(coalesce(p_title, ''));
  cleaned_description text := nullif(btrim(coalesce(p_description, '')), '');
  existing becomuna_auth.organization_event;
  calendar_key uuid;
  event_site uuid := p_site;
BEGIN
  actor_id := becomuna_auth.require_organization_event_actor(p_session, p_digest, p_operation);
  IF p_event IS NULL OR cleaned_title = '' OR length(cleaned_title) > 200
    OR coalesce(length(cleaned_description), 0) > 4000
    OR p_purpose IS NULL OR p_purpose NOT IN ('recruitment', 'community', 'organization')
    OR p_visibility IS NULL OR p_visibility NOT IN ('public', 'members', 'invited')
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
    OR p_ends - p_starts > interval '31 days'
    OR p_timezone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone) THEN
    RAISE EXCEPTION 'invalid organization event' USING ERRCODE = 'check_violation';
  END IF;
  IF p_site IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.operation_sites os
    WHERE os.operation_id = p_operation AND os.site_id = p_site
      AND os.valid_from <= p_starts AND (os.valid_to IS NULL OR os.valid_to >= p_ends)
  ) THEN
    RAISE EXCEPTION 'site not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM pg_advisory_xact_lock(198, hashtext(p_event::text));
  SELECT * INTO existing FROM becomuna_auth.organization_event_record(p_event);
  IF existing.event_id IS NOT NULL THEN
    IF existing.operation_id IS DISTINCT FROM p_operation
      OR existing.purpose IS DISTINCT FROM p_purpose
      OR existing.visibility IS DISTINCT FROM p_visibility
      OR existing.title IS DISTINCT FROM cleaned_title
      OR existing.description IS DISTINCT FROM cleaned_description
      OR existing.starts_at IS DISTINCT FROM p_starts
      OR existing.ends_at IS DISTINCT FROM p_ends
      OR existing.timezone IS DISTINCT FROM p_timezone
      OR existing.space_id IS DISTINCT FROM p_space
      OR (p_site IS NOT NULL AND existing.site_id IS DISTINCT FROM p_site)
      OR existing.organizer_person_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'organization event idempotency conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.calendar_events e WHERE e.id = p_event)
    OR EXISTS (SELECT 1 FROM public.interest_events i WHERE i.id = p_event) THEN
    RAISE EXCEPTION 'organization event idempotency conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_starts <= now() THEN
    RAISE EXCEPTION 'organization event start is in the past' USING ERRCODE = 'check_violation';
  END IF;
  IF p_ends <= now() THEN
    RAISE EXCEPTION 'organization event has ended' USING ERRCODE = 'check_violation';
  END IF;
  IF p_space IS NOT NULL THEN
    event_site := becomuna_auth.organization_event_room(
      p_operation, p_space, p_site, p_event, p_starts, p_ends);
  END IF;

  calendar_key := md5('organization-events:' || p_operation::text || ':' || p_timezone)::uuid;
  INSERT INTO public.calendars(id, operation_id, name, timezone, owner_person_id)
  VALUES (calendar_key, p_operation, 'Organization events', p_timezone, NULL)
  ON CONFLICT DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM public.calendars c
    WHERE c.id = calendar_key AND c.operation_id = p_operation
      AND c.timezone = p_timezone AND c.owner_person_id IS NULL
  ) THEN
    RAISE EXCEPTION 'organization event calendar conflict' USING ERRCODE = 'unique_violation';
  END IF;

  INSERT INTO public.calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (p_event, calendar_key, cleaned_title, 'community_event', p_starts, p_ends, 'scheduled');
  INSERT INTO public.interest_events(
    id, event_id, title, purpose, visibility, publication_state, description,
    site_id, organizer_person_id, revision
  ) VALUES (
    p_event, p_event, cleaned_title, p_purpose, p_visibility, 'draft', cleaned_description,
    event_site, actor_id, 1
  );
  IF p_space IS NOT NULL THEN
    INSERT INTO public.resource_reservations(id, event_id, space_id, starts_at, ends_at, state)
    VALUES (
      md5('organization-event-reservation:' || p_event::text || ':1')::uuid,
      p_event, p_space, p_starts, p_ends, 'confirmed'
    );
  END IF;
  INSERT INTO public.audit_events(
    id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details
  ) VALUES (
    md5('organization-event:created:' || p_event::text)::uuid, actor_id, p_session,
    'organization_event.created', 'interest_event', p_event, clock_timestamp(),
    jsonb_build_object('operationId', p_operation, 'purpose', p_purpose,
      'visibility', p_visibility, 'spaceId', p_space, 'revision', 1)
  );
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.reschedule_organization_event(
  p_session uuid, p_digest text, p_event uuid,
  p_expected_start timestamptz, p_expected_end timestamptz,
  p_starts timestamptz, p_ends timestamptz, p_space uuid
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  ev becomuna_auth.organization_event;
  next_revision integer;
  event_site uuid;
BEGIN
  actor_id := becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_state = 'scheduled' AND ev.starts_at = p_starts
    AND ev.ends_at = p_ends AND ev.space_id IS NOT DISTINCT FROM p_space THEN
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF ev.event_state <> 'scheduled' THEN
    RAISE EXCEPTION 'organization event cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF ev.starts_at IS DISTINCT FROM p_expected_start
    OR ev.ends_at IS DISTINCT FROM p_expected_end THEN
    RAISE EXCEPTION 'schedule changed' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
    OR p_ends - p_starts > interval '31 days' OR p_ends <= now() THEN
    RAISE EXCEPTION 'invalid organization event interval' USING ERRCODE = 'check_violation';
  END IF;
  IF ev.starts_at IS DISTINCT FROM p_starts AND p_starts <= now() THEN
    RAISE EXCEPTION 'organization event start is in the past' USING ERRCODE = 'check_violation';
  END IF;
  next_revision := ev.revision + 1;
  IF p_space IS NOT NULL THEN
    event_site := becomuna_auth.organization_event_room(
      ev.operation_id, p_space, NULL, ev.calendar_event_id, p_starts, p_ends);
    IF ev.site_id IS NOT NULL AND event_site IS DISTINCT FROM ev.site_id THEN
      RAISE EXCEPTION 'room is at another site' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF ev.space_id IS NOT NULL AND ev.space_id IS NOT DISTINCT FROM p_space THEN
    UPDATE public.resource_reservations SET starts_at = p_starts, ends_at = p_ends
    WHERE id = ev.reservation_id;
  ELSE
    UPDATE public.resource_reservations SET state = 'released'
    WHERE event_id = ev.calendar_event_id AND state IN ('held', 'confirmed');
    IF p_space IS NOT NULL THEN
      INSERT INTO public.resource_reservations(id, event_id, space_id, starts_at, ends_at, state)
      VALUES (
        md5('organization-event-reservation:' || p_event::text || ':' || next_revision::text)::uuid,
        ev.calendar_event_id, p_space, p_starts, p_ends, 'confirmed'
      );
    END IF;
  END IF;
  UPDATE public.calendar_events SET starts_at = p_starts, ends_at = p_ends WHERE id = ev.calendar_event_id;
  UPDATE public.interest_events SET
    site_id = coalesce(event_site, site_id), revision = next_revision
  WHERE id = p_event;
  PERFORM becomuna_auth.audit_organization_event(
    actor_id, p_session, p_event, 'rescheduled', next_revision,
    jsonb_build_object('previousStartsAt', ev.starts_at,
      'previousEndsAt', ev.ends_at, 'startsAt', p_starts,
      'endsAt', p_ends, 'spaceId', p_space));
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;


-- The organizer adds one invitee to a scheduled appointment that has not ended.
CREATE FUNCTION becomuna_auth.invite_my_calendar_event_person(
  p_session uuid, p_digest text, p_event uuid, p_person uuid
) RETURNS TABLE(
  event_id uuid, calendar_id uuid, title text, event_state text,
  organization_id uuid, organization_name text, operation_id uuid,
  starts_at timestamptz, ends_at timestamptz, timezone text,
  organizer_person_id uuid, participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_record public.calendar_events%ROWTYPE;
  calendar_record public.calendars%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_event IS NULL OR p_person IS NULL OR p_person = actor_id THEN
    RAISE EXCEPTION 'invalid personal calendar invitee' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173, hashtext(p_event::text));
  SELECT e.* INTO event_record
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id = e.calendar_id
  WHERE e.id = p_event AND c.owner_person_id = actor_id
  FOR UPDATE OF e;
  IF event_record.id IS NULL THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE = '02000';
  END IF;
  SELECT c.* INTO calendar_record FROM public.calendars c WHERE c.id = event_record.calendar_id;
  IF event_record.state <> 'scheduled' OR event_record.ends_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'personal calendar event is closed' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.calendar_participants cp
    WHERE cp.event_id = p_event AND cp.person_id = actor_id AND cp.role = 'organizer'
  ) THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE = '02000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.persons p WHERE p.id = p_person AND p.status = 'active')
    OR NOT (CASE WHEN calendar_record.operation_id IS NULL
      THEN becomuna_auth.calendar_colleague(p_person)
      ELSE becomuna_auth.personal_calendar_operation_person(calendar_record.operation_id, p_person) END) THEN
    RAISE EXCEPTION 'personal calendar invitee not found' USING ERRCODE = '02000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.calendar_participants cp
    WHERE cp.event_id = p_event AND cp.person_id = p_person
  ) THEN
    IF (SELECT count(*) FROM public.calendar_participants cp
        WHERE cp.event_id = p_event AND cp.role = 'invitee') >= 25 THEN
      RAISE EXCEPTION 'personal calendar invitee limit reached' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.calendar_participants(id, event_id, person_id, role, response_state)
    VALUES (
      md5('personal-calendar-participant:' || p_event::text || ':' || p_person::text)::uuid,
      p_event, p_person, 'invitee', 'invited'
    );
    INSERT INTO public.audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
    VALUES (
      gen_random_uuid(), actor_id, p_session, 'personal_calendar.invitee_added',
      'calendar_event', p_event, clock_timestamp(), jsonb_build_object('personId', p_person)
    );
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

-- The organizer removes one invitee. The organizer stays on the appointment.
CREATE FUNCTION becomuna_auth.remove_my_calendar_event_invitee(
  p_session uuid, p_digest text, p_event uuid, p_person uuid
) RETURNS TABLE(
  event_id uuid, calendar_id uuid, title text, event_state text,
  organization_id uuid, organization_name text, operation_id uuid,
  starts_at timestamptz, ends_at timestamptz, timezone text,
  organizer_person_id uuid, participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_record public.calendar_events%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_event IS NULL OR p_person IS NULL OR p_person = actor_id THEN
    RAISE EXCEPTION 'invalid personal calendar invitee' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173, hashtext(p_event::text));
  SELECT e.* INTO event_record
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id = e.calendar_id
  WHERE e.id = p_event AND c.owner_person_id = actor_id
  FOR UPDATE OF e;
  IF event_record.id IS NULL THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE = '02000';
  END IF;
  IF event_record.state <> 'scheduled' THEN
    RAISE EXCEPTION 'personal calendar event is closed' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.calendar_participants cp
  WHERE cp.event_id = p_event AND cp.person_id = p_person AND cp.role = 'invitee';
  IF FOUND THEN
    PERFORM becomuna_auth.archive_calendar_notices(p_event, p_person, NULL);
    UPDATE public.scheduled_reminders reminder
      SET state = 'cancelled'
      WHERE reminder.event_id = p_event AND reminder.person_id = p_person
        AND reminder.state = 'scheduled';
    INSERT INTO public.audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
    VALUES (
      gen_random_uuid(), actor_id, p_session, 'personal_calendar.invitee_removed',
      'calendar_event', p_event, clock_timestamp(), jsonb_build_object('personId', p_person)
    );
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.invite_my_calendar_event_person(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.remove_my_calendar_event_invitee(uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.invite_my_calendar_event_person(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_my_calendar_event_invitee(uuid, text, uuid, uuid) TO becomuna_app;
