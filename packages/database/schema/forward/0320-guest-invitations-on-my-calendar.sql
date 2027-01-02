-- 0320-guest-invitations-on-my-calendar: an emailed invitation is on the
-- calendar of the person it reached.
--
-- Inviting an address that belongs to an account outside the organizer's
-- operation makes a guest, known by email only. That person now sees the event
-- on their own Becomuna calendar, opens it, sees its meeting link and answers
-- there as from the email. Only a verified address of exactly one active
-- account counts. A guest still cannot join Becomuna-hosted video and sees no
-- other guest.
-- Replaces four functions, adds one that no login may call and one index.
-- Changes no stored row.

CREATE INDEX calendar_guests_open_email ON public.calendar_guests (email) WHERE removed_at IS NULL;

-- The open guest invitations sent to the actor's verified addresses, one for
-- each event whose guests have been told of it.
CREATE FUNCTION becomuna_auth.my_calendar_guest_invitations()
RETURNS TABLE(event_id uuid,guest_id uuid,response_state text,responded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (g.event_id) g.event_id,g.id,g.response_state,g.responded_at
  FROM public.person_contacts mine
  JOIN public.persons me ON me.id=mine.person_id AND me.status='active'
  JOIN public.calendar_guests g ON g.email=lower(btrim(mine.value)) AND g.removed_at IS NULL
  WHERE mine.person_id=becomuna_auth.actor() AND mine.kind='email' AND mine.verified_at IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM public.person_contacts other
      JOIN public.persons p ON p.id=other.person_id AND p.status='active'
      WHERE other.kind='email' AND other.verified_at IS NOT NULL
        AND lower(btrim(other.value))=g.email AND other.person_id<>mine.person_id)
    AND becomuna_auth.calendar_guests_informed(g.event_id)
  ORDER BY g.event_id,g.invited_at,g.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_guest_invitations() FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_range(p_start timestamp with time zone, p_end timestamp with time zone, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(event_id uuid, source_id uuid, calendar_id uuid, title text, source_kind text, event_state text, organization_id uuid, organization_name text, operation_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, timezone text, organizer_person_id uuid, participant_id uuid, response_state text, responded_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
         e.starts_at,e.ends_at,
         CASE WHEN c.owner_person_id IS NULL THEN becomuna_auth.event_time_zone(e.id) ELSE c.timezone END,
         c.owner_person_id,
         coalesce((SELECT cp.id FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),guest.guest_id),
         coalesce((SELECT cp.response_state FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),guest.response_state),
         coalesce((SELECT cp.responded_at FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),guest.responded_at)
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
  LEFT JOIN becomuna_auth.my_calendar_guest_invitations() guest ON guest.event_id=e.id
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
      guest.guest_id IS NOT NULL OR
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
    becomuna_auth.school_office_timezone(op.id),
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
$function$;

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
         coalesce((SELECT jsonb_agg(jsonb_build_object(
            'id',cp.id,'personId',cp.person_id,'personName',becomuna_auth.calendar_person_name(cp.person_id,op.id),
            'role',cp.role,'responseState',cp.response_state,'respondedAt',cp.responded_at
          ) ORDER BY cp.role DESC,becomuna_auth.calendar_person_name(cp.person_id,op.id),cp.id)
          FROM public.calendar_participants cp
          WHERE cp.event_id=e.id
            AND (c.owner_person_id=becomuna_auth.actor()
              OR cp.person_id=becomuna_auth.actor()
              OR (c.owner_person_id IS NOT NULL AND cp.person_id=c.owner_person_id))),'[]'::jsonb)
         || CASE WHEN guest.guest_id IS NULL OR EXISTS(SELECT 1 FROM public.calendar_participants own
              WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor()) THEN '[]'::jsonb
            ELSE jsonb_build_array(jsonb_build_object(
              'id',guest.guest_id,'personId',becomuna_auth.actor(),
              'personName',becomuna_auth.calendar_person_name(becomuna_auth.actor(),op.id),
              'role','invitee','responseState',guest.response_state,'respondedAt',guest.responded_at)) END
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  LEFT JOIN public.operations op ON op.id=c.operation_id
  LEFT JOIN public.organizations o ON o.id=op.operator_id
  LEFT JOIN LATERAL becomuna_auth.calendar_event_relation(e.related_ref_id) related ON true
  LEFT JOIN becomuna_auth.my_calendar_guest_invitations() guest ON guest.event_id=e.id
  WHERE e.id=p_event AND (
    guest.guest_id IS NOT NULL OR
    (c.owner_person_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor()))
    OR (c.owner_person_id IS NULL AND e.kind='community_event'
      AND EXISTS(SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published')
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor() AND (own.role='invitee' OR (own.role='registrant' AND own.response_state='accepted')))))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.respond_my_calendar_invitation(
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
  v_guest_id uuid; v_guest_response text;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_response IS NULL OR p_response NOT IN ('accepted','declined','tentative') THEN
    RAISE EXCEPTION 'invalid calendar response' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO event_record FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND (c.owner_person_id IS NOT NULL
      OR (e.kind='community_event' AND EXISTS(SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published')))
    FOR UPDATE OF e;
  IF event_record.id IS NULL THEN RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000'; END IF;
  SELECT cp.* INTO participant_record FROM public.calendar_participants cp
    WHERE cp.event_id=p_event AND cp.person_id=actor_id AND cp.role='invitee' FOR UPDATE;
  IF participant_record.id IS NULL THEN
    SELECT g.guest_id,g.response_state INTO v_guest_id,v_guest_response FROM becomuna_auth.my_calendar_guest_invitations() g WHERE g.event_id=p_event;
    IF NOT FOUND THEN RAISE EXCEPTION 'calendar invitation not found' USING ERRCODE='42501'; END IF;
  END IF;
  IF event_record.state<>'scheduled' OR event_record.ends_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'calendar invitation is closed' USING ERRCODE='23514';
  END IF;
  IF coalesce(participant_record.response_state,v_guest_response) IS DISTINCT FROM p_response THEN
    IF participant_record.id IS NOT NULL THEN
      UPDATE public.calendar_participants
        SET response_state=p_response,responded_at=clock_timestamp() WHERE id=participant_record.id;
    ELSE
      UPDATE public.calendar_guests
        SET response_state=p_response,responded_at=clock_timestamp() WHERE id=v_guest_id;
    END IF;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.invitation_responded',
      'calendar_event',p_event,clock_timestamp(),jsonb_build_object('response',p_response));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_event_link(p_event uuid)
RETURNS TABLE(event_id uuid,url text,set_at timestamptz,can_edit boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_event,l.url,l.set_at,
    becomuna_auth.calendar_event_link_organizer(p_event)=becomuna_auth.actor()
  FROM (SELECT 1) one LEFT JOIN public.calendar_event_links l ON l.event_id=p_event
  WHERE becomuna_auth.calendar_event_link_organizer(p_event)=becomuna_auth.actor()
    OR EXISTS(SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=p_event AND cp.person_id=becomuna_auth.actor()
        AND coalesce(cp.response_state,'accepted')<>'declined')
    OR EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_guest_invitations() g
      WHERE g.event_id=p_event AND g.response_state<>'declined')
    OR EXISTS(SELECT 1 FROM public.interest_events i
      JOIN public.interest_event_registrations r ON r.event_id=i.id
      JOIN public.prospects p ON p.id=r.prospect_id
      WHERE i.event_id=p_event AND p.person_id=becomuna_auth.actor() AND r.state='registered')
$$;
