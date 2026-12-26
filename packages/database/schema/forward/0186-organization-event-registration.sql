-- 0186-organization-event-registration
-- A signed-in person can register for a published public or members event,
-- and cancel that registration. Invited events still use invitations.
-- Registration is stored both as a calendar registrant, so the event appears
-- on the person's calendar, and as an interest-event registration, so notices,
-- online joining, attendance and My Events keep using the existing reads.
-- People of the operation see a published members event before they register.
-- Organizers can list registrants.

CREATE FUNCTION becomuna_auth.organization_event_registration_allowed(p_event uuid, p_person uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ev becomuna_auth.organization_event;
BEGIN
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL OR ev.publication_state <> 'published' OR ev.event_state <> 'scheduled'
     OR ev.ends_at <= clock_timestamp() OR p_person IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.persons p WHERE p.id=p_person AND p.status='active') THEN
    RETURN false;
  END IF;
  IF ev.visibility = 'public' THEN
    RETURN true;
  END IF;
  IF ev.visibility = 'members' THEN
    RETURN becomuna_auth.personal_calendar_operation_person(ev.operation_id, p_person);
  END IF;
  RETURN false;
END $$;

CREATE FUNCTION becomuna_auth.my_organization_event_registration(p_event uuid)
RETURNS TABLE(event_id uuid, state text, registered_at timestamptz, can_register boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid := becomuna_auth.actor(); ev becomuna_auth.organization_event; participant public.calendar_participants%ROWTYPE;
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL OR ev.publication_state <> 'published' THEN
    RAISE EXCEPTION 'organization event not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF ev.visibility = 'members' AND NOT becomuna_auth.personal_calendar_operation_person(ev.operation_id, actor_id)
     AND NOT becomuna_auth.organization_event_authorized(ev.operation_id) THEN
    RAISE EXCEPTION 'organization event not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF ev.visibility = 'invited' AND NOT EXISTS (
      SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=actor_id AND cp.role='invitee')
     AND NOT becomuna_auth.organization_event_authorized(ev.operation_id) THEN
    RAISE EXCEPTION 'organization event not found' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO participant FROM public.calendar_participants cp
    WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=actor_id AND cp.role='registrant';
  RETURN QUERY SELECT p_event,
    CASE
      WHEN participant.id IS NULL THEN 'none'
      WHEN participant.response_state='accepted' THEN 'registered'
      ELSE 'cancelled'
    END,
    participant.responded_at,
    becomuna_auth.organization_event_registration_allowed(p_event, actor_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=actor_id AND cp.role='invitee');
END $$;

CREATE FUNCTION becomuna_auth.register_organization_event(p_session uuid, p_digest text, p_event uuid)
RETURNS TABLE(event_id uuid, state text, registered_at timestamptz, can_register boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ev becomuna_auth.organization_event; participant_id uuid;
    prospect_id uuid; registration_id uuid; registration_state text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM pg_advisory_xact_lock(186, hashtext(p_event::text));
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL THEN
    RAISE EXCEPTION 'organization event not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF ev.visibility = 'invited' THEN
    RAISE EXCEPTION 'invited events use invitations' USING ERRCODE='check_violation';
  END IF;
  IF becomuna_auth.organization_event_registration_allowed(p_event, actor_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'organization event registration unavailable' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=actor_id AND cp.role='invitee') THEN
    RAISE EXCEPTION 'invitees answer the invitation' USING ERRCODE='check_violation';
  END IF;
  participant_id := md5('organization-event-registrant:'||ev.calendar_event_id::text||':'||actor_id::text)::uuid;
  IF EXISTS (SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=actor_id AND cp.role='registrant'
        AND cp.response_state='accepted') THEN
    RETURN QUERY SELECT * FROM becomuna_auth.my_organization_event_registration(p_event);
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.calendar_participants cp
      WHERE cp.event_id=ev.calendar_event_id AND cp.role='registrant' AND cp.response_state='accepted') >= 2000 THEN
    RAISE EXCEPTION 'organization event registration limit reached' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.calendar_participants(id,event_id,person_id,role,response_state,responded_at)
  VALUES (participant_id, ev.calendar_event_id, actor_id, 'registrant', 'accepted', clock_timestamp())
  ON CONFLICT (id) DO UPDATE
    SET response_state='accepted', responded_at=clock_timestamp();
  SELECT p.id INTO prospect_id FROM public.prospects p
    WHERE p.owner_id=ev.organization_id AND p.person_id=actor_id
    ORDER BY p.created_at, p.id LIMIT 1;
  IF prospect_id IS NULL THEN
    prospect_id := md5('organization-event-prospect:'||ev.organization_id::text||':'||actor_id::text)::uuid;
    INSERT INTO public.prospects(id,owner_id,person_id,status)
    VALUES (prospect_id, ev.organization_id, actor_id, 'converted')
    ON CONFLICT (id) DO UPDATE SET person_id=EXCLUDED.person_id, status='converted';
  END IF;
  registration_id := md5('organization-event-registration:'||p_event::text||':'||actor_id::text)::uuid;
  SELECT r.state INTO registration_state FROM public.interest_event_registrations r WHERE r.id=registration_id;
  IF registration_state IN ('attended','no_show') THEN
    RAISE EXCEPTION 'organization event registration unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.interest_event_registrations(id,event_id,prospect_id,state)
  VALUES (registration_id, p_event, prospect_id, 'registered')
  ON CONFLICT (id) DO UPDATE SET state='registered', prospect_id=EXCLUDED.prospect_id;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'organization_event.registered', 'interest_event', p_event,
    clock_timestamp(), jsonb_build_object('personId', actor_id));
  RETURN QUERY SELECT * FROM becomuna_auth.my_organization_event_registration(p_event);
END $$;

CREATE FUNCTION becomuna_auth.cancel_organization_event_registration(p_session uuid, p_digest text, p_event uuid)
RETURNS TABLE(event_id uuid, state text, registered_at timestamptz, can_register boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ev becomuna_auth.organization_event;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM pg_advisory_xact_lock(186, hashtext(p_event::text));
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL THEN
    RAISE EXCEPTION 'organization event not found' USING ERRCODE='insufficient_privilege';
  END IF;
  UPDATE public.calendar_participants cp
    SET response_state='declined', responded_at=clock_timestamp()
    WHERE cp.event_id=ev.calendar_event_id AND cp.person_id=actor_id AND cp.role='registrant'
      AND cp.response_state='accepted';
  IF FOUND THEN
    UPDATE public.interest_event_registrations r
      SET state='cancelled'
      WHERE r.id=md5('organization-event-registration:'||p_event::text||':'||actor_id::text)::uuid
        AND r.state='registered';
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES (gen_random_uuid(), actor_id, p_session, 'organization_event.registration_cancelled', 'interest_event', p_event,
      clock_timestamp(), jsonb_build_object('personId', actor_id));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.my_organization_event_registration(p_event);
END $$;

CREATE FUNCTION becomuna_auth.organization_event_registrations(p_event uuid)
RETURNS TABLE(participant_id uuid, person_id uuid, display_name text, response_state text, responded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ev becomuna_auth.organization_event;
BEGIN
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL THEN RETURN; END IF;
  PERFORM becomuna_auth.require_workspace_operation(ev.operation_id);
  IF becomuna_auth.organization_event_authorized(ev.operation_id) IS NOT TRUE THEN RETURN; END IF;
  RETURN QUERY
  SELECT cp.id, cp.person_id,
    coalesce(profile.display_name, btrim(person.given_name||' '||person.family_name)),
    cp.response_state, cp.responded_at
  FROM public.calendar_participants cp
  JOIN public.persons person ON person.id=cp.person_id
  LEFT JOIN public.person_operation_profiles profile
    ON profile.person_id=cp.person_id AND profile.operation_id=ev.operation_id
  WHERE cp.event_id=ev.calendar_event_id AND cp.role='registrant' AND cp.response_state='accepted'
  ORDER BY 3, cp.id
  LIMIT 2000;
END $$;


CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz,p_end timestamptz,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid,source_id uuid,calendar_id uuid,title text,source_kind text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,starts_at timestamptz,
  ends_at timestamptz,timezone text,organizer_person_id uuid,participant_id uuid,
  response_state text,responded_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT * FROM (
  SELECT e.id,
         CASE WHEN c.owner_person_id IS NOT NULL THEN e.id
           WHEN closure.id IS NOT NULL THEN closure.id
           WHEN e.kind='community_event' THEN (
             SELECT i.id FROM public.interest_events i
             WHERE i.event_id=e.id ORDER BY i.id LIMIT 1)
           WHEN e.kind='tutoring' THEN (
             SELECT sg.id FROM public.study_group_sessions sg
             WHERE sg.event_id=e.id ORDER BY sg.id LIMIT 1)
           WHEN e.kind='conference' THEN (
             SELECT cs.series_id FROM public.conference_slots cs
             WHERE cs.event_id=e.id ORDER BY cs.id LIMIT 1)
           WHEN e.kind='supervision' THEN (
             SELECT b.id FROM public.supervision_blocks b
             WHERE b.event_id=e.id ORDER BY b.id LIMIT 1)
           WHEN teaching.class_id IS NOT NULL THEN teaching.class_id
           ELSE (
             SELECT s.id FROM public.class_sessions s
             WHERE s.event_id=e.id ORDER BY s.id LIMIT 1) END,
         c.id,e.title,
         CASE WHEN c.owner_person_id IS NOT NULL THEN 'personal'
           WHEN closure.id IS NOT NULL THEN 'closure'
           WHEN e.kind='community_event' THEN 'event'
           WHEN e.kind='conference' THEN 'conference'
           WHEN e.kind='supervision' THEN 'supervision'
           WHEN teaching.class_id IS NOT NULL THEN 'teaching'
           ELSE 'learning' END,
         e.state,coalesce(o.id,related.organization_id),coalesce(o.name,related.organization_name),op.id,
         e.starts_at,e.ends_at,c.timezone,c.owner_person_id,
         (SELECT cp.id FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.response_state FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.responded_at FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1)
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  LEFT JOIN public.operations op ON op.id=c.operation_id
  LEFT JOIN public.organizations o ON o.id=op.operator_id
  LEFT JOIN LATERAL becomuna_auth.calendar_event_relation(e.related_ref_id) related ON true
  LEFT JOIN public.operation_closures closure
    ON closure.event_id=e.id AND closure.withdrawn_at IS NULL AND c.owner_person_id IS NULL
  LEFT JOIN LATERAL (
    SELECT s.class_id FROM public.class_sessions s
    JOIN public.class_staff_assignments a ON a.class_id=s.class_id
    WHERE c.owner_person_id IS NULL AND e.kind IN ('instruction','field_trip','meeting','other')
      AND s.event_id=e.id AND a.person_id=becomuna_auth.actor()
      AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)
    ORDER BY s.class_id LIMIT 1
  ) teaching ON true
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (closure.id IS NOT NULL
        AND becomuna_auth.personal_calendar_operation_person(op.id,becomuna_auth.actor()) IS TRUE) OR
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
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor())) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND e.state='scheduled' AND EXISTS(
        SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published' AND i.visibility='members'
          AND becomuna_auth.personal_calendar_operation_person(op.id, becomuna_auth.actor()))) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() AND (cp.role='invitee' OR (cp.role='registrant' AND cp.response_state='accepted')))) OR
      teaching.class_id IS NOT NULL OR
      (c.owner_person_id IS NULL AND e.kind='conference' AND EXISTS(
        SELECT 1 FROM public.conference_slots cs
        JOIN public.conference_series sr ON sr.id=cs.series_id
        JOIN public.conference_bookings b ON b.slot_id=cs.id
        WHERE cs.event_id=e.id AND sr.operation_id=op.id
          AND b.state IN ('booked','completed','no_show')
          AND (sr.organizer_id=becomuna_auth.actor() OR b.booker_id=becomuna_auth.actor()
            OR b.learner_id=becomuna_auth.actor()))) OR
      (c.owner_person_id IS NULL AND e.kind='supervision' AND EXISTS(
        SELECT 1 FROM public.supervision_blocks b
        JOIN public.supervision_staff st ON st.block_id=b.id
        WHERE b.event_id=e.id AND b.operation_id=op.id
          AND st.person_id=becomuna_auth.actor() AND st.released_at IS NULL))
    )
  UNION ALL
  SELECT d.assignment_id,d.class_id,NULL::uuid,d.title,'due','scheduled',o.id,o.name,op.id,
    d.due_at,d.due_at,
    coalesce((SELECT c.timezone FROM public.calendars c
      WHERE c.operation_id=op.id AND c.owner_person_id IS NULL
      ORDER BY c.created_at,c.id LIMIT 1),'UTC'),
    NULL::uuid,NULL::uuid,NULL::text,NULL::timestamptz
  FROM becomuna_auth.person_assignment_due_dates(becomuna_auth.actor(),p_start,p_end) d
  JOIN public.operations op ON op.id=d.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND (p_after IS NULL OR d.assignment_id>p_after)
  UNION ALL
  SELECT fam.row_id,fam.class_id,NULL::uuid,fam.title,'family',fam.record_state,o.id,o.name,op.id,
    fam.starts_at,fam.ends_at,fam.timezone,NULL::uuid,NULL::uuid,NULL::text,NULL::timestamptz
  FROM becomuna_auth.my_family_calendar(p_start,p_end) fam
  JOIN public.operations op ON op.id=fam.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND (p_after IS NULL OR fam.row_id>p_after)
  ) entries
  ORDER BY 1
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_event(p_event uuid)
RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,c.id,e.title,e.state,coalesce(o.id,related.organization_id),
         coalesce(o.name,related.organization_name),op.id,e.starts_at,e.ends_at,c.timezone,
         c.owner_person_id,
         (SELECT jsonb_agg(jsonb_build_object(
            'id',cp.id,'personId',cp.person_id,'personName',becomuna_auth.calendar_person_name(cp.person_id,op.id),
            'role',cp.role,'responseState',cp.response_state,'respondedAt',cp.responded_at
          ) ORDER BY cp.role DESC,becomuna_auth.calendar_person_name(cp.person_id,op.id),cp.id)
          FROM public.calendar_participants cp
          WHERE cp.event_id=e.id
            AND (c.owner_person_id=becomuna_auth.actor()
              OR cp.person_id=becomuna_auth.actor()
              OR (c.owner_person_id IS NOT NULL AND cp.person_id=c.owner_person_id)))
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  LEFT JOIN public.operations op ON op.id=c.operation_id
  LEFT JOIN public.organizations o ON o.id=op.operator_id
  LEFT JOIN LATERAL becomuna_auth.calendar_event_relation(e.related_ref_id) related ON true
  WHERE e.id=p_event AND (
    (c.owner_person_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor()))
    OR (c.owner_person_id IS NULL AND e.kind='community_event'
      AND EXISTS(SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published')
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor() AND (own.role='invitee' OR (own.role='registrant' AND own.response_state='accepted')))))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.organization_event_registration_allowed(uuid,uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.my_organization_event_registration(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.register_organization_event(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_organization_event_registration(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_registrations(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_organization_event_registration(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.register_organization_event(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_organization_event_registration(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_event_registrations(uuid) TO becomuna_app;
