-- WS-CALENDAR: the family view, office hours, busy times and meeting links.
--
-- 1. my_calendar_range adds the family source for guardians: the class
--    sessions and due dates of each learner the guardian holds current
--    authority over (attendance or enrollment for sessions, gradebook for due
--    dates) and is a guardian for in the operation, under the 0120 rule that
--    adult learners' schedules go to the learner alone. Titles carry the
--    learner's name; the row id is derived from the learner and the record.
-- 2. create_conference_slot_run: repeating bookable availability (office
--    hours). Each week for up to 26 weeks it creates back-to-back slots of a
--    fixed length at the same local time in the calendar's time zone, through
--    create_conference_slot, so slots stay ordinary and replays are exact.
-- 3. personal_calendar_busy: which of up to 25 people taking part in an
--    operation are scheduled in a window of at most 24 hours, without saying
--    what they are doing.
-- 4. calendar_event_links: one https meeting link per appointment or
--    organization event, set by its organizer and shown to its participants.

CREATE TABLE public.calendar_event_links (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL UNIQUE REFERENCES public.calendar_events(id),
  url text NOT NULL CHECK (url ~ '^https://[^[:space:]]+$' AND length(url)<=500),
  set_by uuid NOT NULL REFERENCES public.persons(id),
  set_at timestamptz NOT NULL
);
COMMENT ON TABLE public.calendar_event_links
  IS 'Meeting link of an appointment or organization event';
REVOKE ALL ON public.calendar_event_links FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Family view
-- ---------------------------------------------------------------------------

-- Learners the actor may see the schedule of in an operation, for a purpose.
CREATE FUNCTION becomuna_auth.calendar_family_dependents(p_purpose text)
RETURNS TABLE(dependent_id uuid,operation_id uuid,display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT ga.dependent_id,ce.operation_id,
    coalesce(pop.display_name,nullif(btrim(p.preferred_name),''),p.given_name)
  FROM public.guardian_authorities ga
  JOIN public.persons p ON p.id=ga.dependent_id AND p.status='active'
  JOIN public.class_enrollments ce ON ce.person_id=ga.dependent_id AND ce.state='active'
  LEFT JOIN public.person_operation_profiles pop
    ON pop.person_id=ga.dependent_id AND pop.operation_id=ce.operation_id
  WHERE ga.guardian_id=becomuna_auth.actor()
    AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
    AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
    AND becomuna_auth.actor() IN (
      SELECT becomuna_auth.notification_guardians(ga.dependent_id,ce.operation_id,p_purpose))
$$;

CREATE FUNCTION becomuna_auth.my_family_calendar(p_start timestamptz,p_end timestamptz)
RETURNS TABLE(
  row_id uuid,class_id uuid,title text,record_state text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT md5('family-calendar:'||d.dependent_id::text||':'||e.id::text)::uuid,s.class_id,
    d.display_name||': '||e.title,e.state,d.operation_id,e.starts_at,e.ends_at,cal.timezone
  FROM (SELECT * FROM becomuna_auth.calendar_family_dependents('attendance')
        UNION SELECT * FROM becomuna_auth.calendar_family_dependents('enrollment')) d
  JOIN public.class_enrollments ce ON ce.person_id=d.dependent_id
    AND ce.operation_id=d.operation_id AND ce.state='active'
  JOIN public.class_sessions s ON s.class_id=ce.class_id
  JOIN public.calendar_events e ON e.id=s.event_id
  JOIN public.calendars cal ON cal.id=e.calendar_id
  WHERE e.starts_at<p_end AND e.ends_at>p_start
    AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
    AND NOT becomuna_auth.calendar_person_is_adult(d.dependent_id,d.operation_id,e.starts_at,cal.timezone)
  UNION
  SELECT md5('family-calendar:'||d.dependent_id::text||':'||dd.assignment_id::text)::uuid,dd.class_id,
    d.display_name||': '||dd.title||' due','scheduled',d.operation_id,dd.due_at,dd.due_at,
    coalesce((SELECT c.timezone FROM public.calendars c
      WHERE c.operation_id=d.operation_id AND c.owner_person_id IS NULL
      ORDER BY c.created_at,c.id LIMIT 1),'UTC')
  FROM becomuna_auth.calendar_family_dependents('gradebook') d
  CROSS JOIN LATERAL becomuna_auth.person_assignment_due_dates(d.dependent_id,p_start,p_end) dd
  WHERE dd.operation_id=d.operation_id
    AND NOT becomuna_auth.calendar_person_is_adult(d.dependent_id,d.operation_id,dd.due_at,'UTC')
$$;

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
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() AND cp.role='invitee')) OR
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

-- ---------------------------------------------------------------------------
-- 2. Office hours: a weekly run of bookable conference slots
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.create_conference_slot_run(
  p_session uuid,p_digest text,p_series uuid,p_run uuid,p_calendar uuid,p_title text,
  p_first_start timestamptz,p_slot_minutes integer,p_slots_per_day integer,p_weeks integer,
  p_capacity integer
) RETURNS TABLE(slot_id uuid,event_id uuid,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_timezone text; v_start timestamptz; v_slot uuid;
BEGIN
  IF p_run IS NULL OR p_first_start IS NULL OR date_trunc('minute',p_first_start)<>p_first_start
    OR p_slot_minutes IS NULL OR p_slot_minutes NOT BETWEEN 5 AND 240
    OR p_slots_per_day IS NULL OR p_slots_per_day NOT BETWEEN 1 AND 12
    OR p_weeks IS NULL OR p_weeks NOT BETWEEN 1 AND 26
    OR p_slot_minutes*p_slots_per_day>720 THEN
    RAISE EXCEPTION 'office hours are invalid' USING ERRCODE='23514';
  END IF;
  SELECT c.timezone INTO v_timezone FROM public.calendars c WHERE c.id=p_calendar;
  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'conference calendar not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  FOR w IN 1..p_weeks LOOP
    FOR s IN 1..p_slots_per_day LOOP
      v_start:=becomuna_auth.calendar_series_start(p_first_start,v_timezone,'weekly',1,w)
        +make_interval(mins=>p_slot_minutes*(s-1));
      v_slot:=md5('conference-slot-run:'||p_run::text||':'||w::text||':'||s::text)::uuid;
      -- Checks the organizer, series state, calendar and capacity, and
      -- replays a slot created by an earlier attempt.
      PERFORM becomuna_auth.create_conference_slot(p_session,p_digest,p_series,v_slot,
        md5('conference-slot-run-event:'||p_run::text||':'||w::text||':'||s::text)::uuid,
        p_calendar,p_title,v_start,v_start+make_interval(mins=>p_slot_minutes),p_capacity);
    END LOOP;
  END LOOP;
  RETURN QUERY
  SELECT cs.id,e.id,e.starts_at,e.ends_at
  FROM generate_series(1,p_weeks) w CROSS JOIN generate_series(1,p_slots_per_day) s
  JOIN public.conference_slots cs
    ON cs.id=md5('conference-slot-run:'||p_run::text||':'||w::text||':'||s::text)::uuid
  JOIN public.calendar_events e ON e.id=cs.event_id
  ORDER BY e.starts_at;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Busy times
-- ---------------------------------------------------------------------------

-- Whether a person has something scheduled that overlaps the window: their own
-- or accepted calendar entries, sessions they teach or study in, and booked
-- conferences.
CREATE FUNCTION becomuna_auth.calendar_person_busy(
  p_person uuid,p_start timestamptz,p_end timestamptz
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.calendar_events e JOIN public.calendars c ON c.id=e.calendar_id
    WHERE c.owner_person_id=p_person AND e.state='scheduled'
      AND e.starts_at<p_end AND e.ends_at>p_start)
  OR EXISTS(
    SELECT 1 FROM public.calendar_participants cp JOIN public.calendar_events e ON e.id=cp.event_id
    WHERE cp.person_id=p_person AND e.state='scheduled'
      AND coalesce(cp.response_state,'accepted') IN ('accepted','tentative')
      AND e.starts_at<p_end AND e.ends_at>p_start)
  OR EXISTS(
    SELECT 1 FROM public.class_staff_assignments a JOIN public.class_sessions s ON s.class_id=a.class_id
    JOIN public.calendar_events e ON e.id=s.event_id
    WHERE a.person_id=p_person AND e.state='scheduled'
      AND e.starts_at<p_end AND e.ends_at>p_start
      AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at))
  OR EXISTS(
    SELECT 1 FROM public.class_enrollments ce JOIN public.class_sessions s ON s.class_id=ce.class_id
    JOIN public.calendar_events e ON e.id=s.event_id
    WHERE ce.person_id=p_person AND ce.state='active' AND e.state='scheduled'
      AND e.starts_at<p_end AND e.ends_at>p_start
      AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at))
  OR EXISTS(
    SELECT 1 FROM public.conference_series cs JOIN public.conference_slots sl ON sl.series_id=cs.id
    JOIN public.calendar_events e ON e.id=sl.event_id
    WHERE cs.organizer_id=p_person AND e.state='scheduled'
      AND EXISTS(SELECT 1 FROM public.conference_bookings b WHERE b.slot_id=sl.id AND b.state='booked')
      AND e.starts_at<p_end AND e.ends_at>p_start)
$$;

-- Which of the named people are busy in the window. The actor and each person
-- must take part in the operation; nothing about the entries is returned.
CREATE FUNCTION becomuna_auth.personal_calendar_busy(
  p_operation uuid,p_persons uuid[],p_start timestamptz,p_end timestamptz
) RETURNS TABLE(person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_operation IS NULL OR p_persons IS NULL OR cardinality(p_persons) NOT BETWEEN 1 AND 25
    OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end-p_start>interval '24 hours' THEN
    RAISE EXCEPTION 'busy time request is invalid' USING ERRCODE='23514';
  END IF;
  IF NOT becomuna_auth.personal_calendar_operation_person(p_operation,becomuna_auth.actor()) THEN
    RAISE EXCEPTION 'calendar operation not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT DISTINCT p.id FROM unnest(p_persons) p(id)
  WHERE becomuna_auth.personal_calendar_operation_person(p_operation,p.id)
    AND becomuna_auth.calendar_person_busy(p.id,p_start,p_end)
  ORDER BY p.id;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Meeting links
-- ---------------------------------------------------------------------------

-- The organizer of an appointment (the owner of its personal calendar) or of
-- an organization event.
CREATE FUNCTION becomuna_auth.calendar_event_link_organizer(p_event uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce(
    (SELECT c.owner_person_id FROM public.calendar_events e JOIN public.calendars c ON c.id=e.calendar_id
      WHERE e.id=p_event AND c.owner_person_id IS NOT NULL),
    (SELECT i.organizer_person_id FROM public.interest_events i
      WHERE i.event_id=p_event AND i.organizer_person_id IS NOT NULL ORDER BY i.id LIMIT 1))
$$;

CREATE FUNCTION becomuna_auth.set_my_calendar_event_link(
  p_session uuid,p_digest text,p_event uuid,p_url text
) RETURNS TABLE(event_id uuid,url text,set_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; v_url text:=nullif(btrim(p_url),'');
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_event IS NULL OR becomuna_auth.calendar_event_link_organizer(p_event) IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'meeting link not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_url IS NOT NULL AND (v_url !~ '^https://[^[:space:]]+$' OR length(v_url)>500) THEN
    RAISE EXCEPTION 'meeting link must be an https address' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.calendar_events e WHERE e.id=p_event FOR UPDATE;
  IF v_url IS NULL THEN
    DELETE FROM public.calendar_event_links l WHERE l.event_id=p_event;
  ELSE
    INSERT INTO public.calendar_event_links(id,event_id,url,set_by,set_at)
    VALUES(p_event,p_event,v_url,actor_id,clock_timestamp())
    ON CONFLICT ON CONSTRAINT calendar_event_links_event_id_key DO UPDATE
      SET url=EXCLUDED.url,set_by=EXCLUDED.set_by,set_at=EXCLUDED.set_at
      WHERE public.calendar_event_links.url<>EXCLUDED.url;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,
    CASE WHEN v_url IS NULL THEN 'calendar.meeting_link_removed' ELSE 'calendar.meeting_link_set' END,
    'calendar_event',p_event,clock_timestamp(),'{}'::jsonb);
  RETURN QUERY SELECT p_event,l.url,l.set_at FROM (SELECT 1) one
    LEFT JOIN public.calendar_event_links l ON l.event_id=p_event;
END $$;

-- The link of an event the actor organizes or takes part in.
CREATE FUNCTION becomuna_auth.my_calendar_event_link(p_event uuid)
RETURNS TABLE(event_id uuid,url text,set_at timestamptz,can_edit boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_event,l.url,l.set_at,
    becomuna_auth.calendar_event_link_organizer(p_event)=becomuna_auth.actor()
  FROM (SELECT 1) one LEFT JOIN public.calendar_event_links l ON l.event_id=p_event
  WHERE becomuna_auth.calendar_event_link_organizer(p_event)=becomuna_auth.actor()
    OR EXISTS(SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=p_event AND cp.person_id=becomuna_auth.actor()
        AND coalesce(cp.response_state,'accepted')<>'declined')
    OR EXISTS(SELECT 1 FROM public.interest_events i
      JOIN public.interest_event_registrations r ON r.event_id=i.id
      JOIN public.prospects p ON p.id=r.prospect_id
      WHERE i.event_id=p_event AND p.person_id=becomuna_auth.actor() AND r.state='registered')
$$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_family_dependents(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_family_calendar(timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_person_busy(uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_event_link_organizer(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_conference_slot_run(uuid,text,uuid,uuid,uuid,text,timestamptz,integer,integer,integer,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.personal_calendar_busy(uuid,uuid[],timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_my_calendar_event_link(uuid,text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_event_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_conference_slot_run(uuid,text,uuid,uuid,uuid,text,timestamptz,integer,integer,integer,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.personal_calendar_busy(uuid,uuid[],timestamptz,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_my_calendar_event_link(uuid,text,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_event_link(uuid) TO becomuna_app;
