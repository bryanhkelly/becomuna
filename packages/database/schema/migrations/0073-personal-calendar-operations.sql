-- Person-owned calendars and invitations reuse the canonical scheduling records.
-- Existing institutional calendars and non-RSVP participants retain null ownership/response fields.
ALTER TABLE public.calendars ADD COLUMN IF NOT EXISTS owner_person_id uuid REFERENCES public.persons(id);
CREATE UNIQUE INDEX IF NOT EXISTS calendars_personal_operation_owner_key
  ON public.calendars(operation_id,owner_person_id) WHERE owner_person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_calendars_owner_person_id ON public.calendars(owner_person_id);

ALTER TABLE public.calendar_participants ADD COLUMN IF NOT EXISTS response_state text;
ALTER TABLE public.calendar_participants ADD COLUMN IF NOT EXISTS responded_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.calendar_participants'::regclass AND conname='calendar_participants_response_allowed') THEN
    ALTER TABLE public.calendar_participants ADD CONSTRAINT calendar_participants_response_allowed
      CHECK(response_state IS NULL OR response_state IN ('invited','accepted','declined','tentative'));
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.calendar_participants'::regclass AND conname='calendar_participants_response_timestamp') THEN
    ALTER TABLE public.calendar_participants ADD CONSTRAINT calendar_participants_response_timestamp
      CHECK((response_state IS NULL OR response_state='invited')=(responded_at IS NULL));
  END IF;
END $$;

-- Existing operation profiles, active operation roles and current Class
-- participation establish a shared personal-scheduling context without
-- requiring a duplicate learner record.
CREATE FUNCTION becomuna_auth.personal_calendar_operation_person(p_operation uuid,p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.persons WHERE id=p_person AND status='active') AND (
    EXISTS(SELECT 1 FROM public.person_operation_profiles profile
      WHERE profile.operation_id=p_operation AND profile.person_id=p_person) OR
    EXISTS(SELECT 1 FROM public.role_assignments assignment
      JOIN public.entity_refs scope ON scope.id=assignment.scope_id
      WHERE assignment.person_id=p_person AND scope.operation_id=p_operation
        AND assignment.revoked_at IS NULL AND assignment.valid_from<=now()
        AND (assignment.valid_to IS NULL OR assignment.valid_to>now())) OR
    EXISTS(SELECT 1 FROM public.class_enrollments enrollment
      WHERE enrollment.operation_id=p_operation AND enrollment.person_id=p_person
        AND enrollment.state IN ('active','pending') AND enrollment.starts_at<=now()
        AND (enrollment.ends_at IS NULL OR enrollment.ends_at>now()))
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_calendar_operation_person(uuid,uuid) FROM PUBLIC,becomuna_app;

-- A personal event is visible only to its participants. Organizers see every
-- participant; invitees see the organizer and themselves, never other invitees.
CREATE FUNCTION becomuna_auth.my_calendar_event(p_event uuid)
RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,c.id,e.title,e.state,o.id,o.name,op.id,e.starts_at,e.ends_at,c.timezone,
         c.owner_person_id,
         (SELECT jsonb_agg(jsonb_build_object(
            'id',cp.id,'personId',cp.person_id,'personName',coalesce(
              profile.display_name,btrim(person.given_name || ' ' || person.family_name)
            ),
            'role',cp.role,'responseState',cp.response_state,'respondedAt',cp.responded_at
          ) ORDER BY cp.role DESC,coalesce(
            profile.display_name,btrim(person.given_name || ' ' || person.family_name)
          ),cp.id)
          FROM public.calendar_participants cp
          JOIN public.persons person ON person.id=cp.person_id
          LEFT JOIN public.person_operation_profiles profile
            ON profile.person_id=cp.person_id AND profile.operation_id=op.id
          WHERE cp.event_id=e.id
            AND (c.owner_person_id=becomuna_auth.actor()
              OR cp.person_id=becomuna_auth.actor()
              OR cp.person_id=c.owner_person_id))
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE e.id=p_event AND c.owner_person_id IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.calendar_participants own
      WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor())
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_event(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_event(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.create_my_calendar_event(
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
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF p_event IS NULL OR p_title IS NULL OR btrim(p_title)='' OR length(p_title)>200
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR p_ends-p_starts>interval '366 days'
    OR p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone)
    OR cardinality(coalesce(p_invitees,'{}'::uuid[]))>25 OR actor_id=ANY(coalesce(p_invitees,'{}'::uuid[]))
    OR (SELECT count(DISTINCT invitee) FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee)<>cardinality(coalesce(p_invitees,'{}'::uuid[])) THEN
    RAISE EXCEPTION 'invalid personal calendar event' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.operations WHERE id=p_operation AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'operation not found' USING ERRCODE='02000'; END IF;
  IF NOT becomuna_auth.personal_calendar_operation_person(p_operation,actor_id) THEN
    RAISE EXCEPTION 'personal calendar organizer not found' USING ERRCODE='42501';
  END IF;
  IF EXISTS(
    SELECT 1
    FROM unnest(coalesce(p_invitees,'{}'::uuid[])) requested(person_id)
    WHERE NOT becomuna_auth.personal_calendar_operation_person(
      p_operation,requested.person_id
    )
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
      WHERE c.id=existing_event.calendar_id AND c.owner_person_id=actor_id AND c.operation_id=p_operation;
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

  calendar_id:=md5('personal-calendar:'||p_operation::text||':'||actor_id::text)::uuid;
  INSERT INTO public.calendars(id,operation_id,name,timezone,owner_person_id)
  VALUES(calendar_id,p_operation,'Personal calendar',p_timezone,actor_id)
  ON CONFLICT(operation_id,owner_person_id) WHERE owner_person_id IS NOT NULL DO NOTHING;
  SELECT c.id INTO calendar_id FROM public.calendars c
    WHERE c.operation_id=p_operation AND c.owner_person_id=actor_id;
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
    jsonb_build_object('operationId',p_operation,'inviteePersonIds',expected_invitees));
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.create_my_calendar_event(uuid,text,uuid,uuid,text,timestamptz,timestamptz,text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_my_calendar_event(uuid,text,uuid,uuid,text,timestamptz,timestamptz,text,uuid[]) TO becomuna_app;

CREATE FUNCTION becomuna_auth.respond_my_calendar_invitation(
  p_session uuid,p_digest text,p_event uuid,p_response text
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
  participant_record public.calendar_participants%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_response IS NULL OR p_response NOT IN ('accepted','declined','tentative') THEN
    RAISE EXCEPTION 'invalid calendar response' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO event_record FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND c.owner_person_id IS NOT NULL FOR UPDATE;
  IF event_record.id IS NULL THEN RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000'; END IF;
  SELECT cp.* INTO participant_record FROM public.calendar_participants cp
    WHERE cp.event_id=p_event AND cp.person_id=actor_id AND cp.role='invitee' FOR UPDATE;
  IF participant_record.id IS NULL THEN RAISE EXCEPTION 'calendar invitation not found' USING ERRCODE='42501'; END IF;
  IF event_record.state<>'scheduled' OR event_record.ends_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'calendar invitation is closed' USING ERRCODE='23514';
  END IF;
  IF participant_record.response_state IS DISTINCT FROM p_response THEN
    UPDATE public.calendar_participants
      SET response_state=p_response,responded_at=clock_timestamp() WHERE id=participant_record.id;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.invitation_responded',
      'calendar_event',p_event,clock_timestamp(),jsonb_build_object('response',p_response));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.respond_my_calendar_invitation(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.respond_my_calendar_invitation(uuid,text,uuid,text) TO becomuna_app;

-- Preserve existing learning/tutoring/community projections while adding stable
-- source identity and the current viewer's personal invitation state.
DROP FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid);
CREATE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz,p_end timestamptz,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid,source_id uuid,calendar_id uuid,title text,source_kind text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,starts_at timestamptz,
  ends_at timestamptz,timezone text,organizer_person_id uuid,participant_id uuid,
  response_state text,responded_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,
         CASE WHEN c.owner_person_id IS NOT NULL THEN e.id
           WHEN e.kind='community_event' THEN (SELECT i.id FROM public.interest_events i WHERE i.event_id=e.id)
           WHEN e.kind='tutoring' THEN (SELECT sg.id FROM public.study_group_sessions sg WHERE sg.event_id=e.id)
           ELSE (SELECT s.id FROM public.class_sessions s WHERE s.event_id=e.id) END,
         c.id,e.title,
         CASE WHEN c.owner_person_id IS NOT NULL THEN 'personal'
           WHEN e.kind='community_event' THEN 'event' ELSE 'learning' END,
         e.state,o.id,o.name,op.id,e.starts_at,e.ends_at,c.timezone,c.owner_person_id,
         (SELECT cp.id FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.response_state FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.responded_at FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1)
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (c.owner_person_id IS NULL AND e.kind<>'community_event' AND EXISTS(
        SELECT 1 FROM public.class_sessions s
        JOIN public.class_enrollments ce ON ce.class_id=s.class_id
        WHERE s.event_id=e.id AND ce.person_id=becomuna_auth.actor()
          AND ce.operation_id=op.id AND ce.starts_at<=e.starts_at
          AND (ce.ends_at IS NULL OR e.starts_at<ce.ends_at)
          AND ((ce.state IN ('active','pending') AND ce.starts_at<=now()
              AND (ce.ends_at IS NULL OR ce.ends_at>now()))
            OR (ce.state IN ('completed','withdrawn','transferred')
              AND ce.ends_at IS NOT NULL AND e.ends_at<=now())))) OR
      (c.owner_person_id IS NULL AND e.kind='tutoring' AND op.status='active' AND EXISTS(
        SELECT 1 FROM public.study_group_sessions sg_session
        JOIN public.study_groups sg ON sg.id=sg_session.group_id
        JOIN public.classes cls ON cls.id=sg.class_id
        JOIN public.deployments dep ON dep.id=cls.deployment_id
        WHERE sg_session.event_id=e.id AND dep.operation_id=op.id
          AND sg.state='active'
          AND (
            EXISTS(
              SELECT 1 FROM public.study_group_members m
              JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
              JOIN public.enrollments en ON en.id=ce.enrollment_id
              WHERE m.group_id=sg.id AND m.class_id=cls.id AND m.state='active'
                AND ce.class_id=cls.id AND ce.operation_id=op.id
                AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
                AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
                AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
                AND en.state='active' AND en.starts_at<=now() AND (en.ends_at IS NULL OR en.ends_at>now())
                AND becomuna_auth.study_group_participation_allowed(sg.id,ce.id)
            ) OR (
              becomuna_auth.has_role_permission(op.id,dep.id,cls.id,'manage_delivery')
              AND EXISTS(
                SELECT 1 FROM public.class_staff_assignments a
                WHERE a.class_id=cls.id AND a.person_id=becomuna_auth.actor()
                  AND a.role IN ('teacher','instructor','facilitator')
                  AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
              )
            )
          ))) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.interest_events i
        JOIN public.interest_event_registrations r ON r.event_id=i.id
        JOIN public.prospects p ON p.id=r.prospect_id
        WHERE i.event_id=e.id AND p.person_id=becomuna_auth.actor()
          AND p.owner_id=o.id AND r.state IN ('registered','attended','no_show'))) OR
      (c.owner_person_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor()))
    )
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid) TO becomuna_app;
