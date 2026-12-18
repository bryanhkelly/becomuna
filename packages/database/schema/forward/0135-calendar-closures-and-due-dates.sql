-- WS-CALENDAR: school closure days and assignment due dates on calendars.
--
-- 1. operation_closures: a named day or run of days on which the operation
--    holds no classes (holiday, weather, staff day). Declaring one adds an
--    all-day entry to the operation's "School calendar" and cancels every
--    class session that starts in it and has not begun, through the same
--    state changes as a single cancellation, so learners and guardians get the
--    existing cancellation notices and rooms are released. Withdrawing a
--    closure removes the entry; cancelled sessions stay cancelled.
-- 2. operation_school_calendar: years, terms, grading periods and closures of
--    one operation, for the school calendar screen.
-- 3. my_calendar_range adds two sources:
--    - closure: closures of operations the person takes part in;
--    - due: published assignments with a due date that were issued to the
--      person's current class enrollment. The row id is the assignment and
--      the source id is the class; start and end are both the due time.
-- 4. workspace_calendar_range adds the same two sources for one operation.
-- 5. issue_assignment_due_reminders: one reminder per learner and due time, a
--    day before, run by the communications worker with calendar reminders.
-- 6. The notification class, email title and email purpose functions add the
--    due-date reminder: action required, so email follows the alerts choice.

CREATE TABLE public.operation_closures (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  event_id uuid NOT NULL UNIQUE REFERENCES public.calendar_events(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('holiday','weather','staff_day','other')),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  declared_by uuid NOT NULL REFERENCES public.persons(id),
  cancelled_sessions integer NOT NULL CHECK (cancelled_sessions>=0),
  withdrawn_at timestamptz,
  CHECK (ends_on>=starts_on AND ends_on-starts_on<=30)
);
CREATE INDEX operation_closures_operation ON public.operation_closures(operation_id,starts_on);
COMMENT ON TABLE public.operation_closures
  IS 'Day or run of days with no classes in an operation';
REVOKE ALL ON public.operation_closures FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Declare and withdraw
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.declare_operation_closure(
  p_session uuid,p_digest text,p_operation uuid,p_closure uuid,
  p_name text,p_kind text,p_starts date,p_ends date,p_timezone text
) RETURNS TABLE(closure_id uuid,event_id uuid,cancelled_sessions integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; existing public.operation_closures%ROWTYPE;
  v_calendar uuid; v_start timestamptz; v_end timestamptz; v_cancelled integer:=0; r record;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  IF p_closure IS NULL OR length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 120
    OR p_kind IS NULL OR p_kind NOT IN ('holiday','weather','staff_day','other')
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<p_starts OR p_ends-p_starts>30
    OR p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone) THEN
    RAISE EXCEPTION 'invalid closure' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(174,hashtext('operation-closure:'||p_closure::text));
  SELECT * INTO existing FROM public.operation_closures c WHERE c.id=p_closure;
  IF existing.id IS NOT NULL THEN
    IF existing.operation_id<>p_operation OR existing.name<>btrim(p_name) OR existing.kind<>p_kind
      OR existing.starts_on<>p_starts OR existing.ends_on<>p_ends THEN
      RAISE EXCEPTION 'closure idempotency conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT existing.id,existing.event_id,existing.cancelled_sessions;
    RETURN;
  END IF;
  v_start:=p_starts::timestamp AT TIME ZONE p_timezone;
  v_end:=(p_ends+1)::timestamp AT TIME ZONE p_timezone;
  IF v_end<=now() THEN
    RAISE EXCEPTION 'closure has passed' USING ERRCODE='23514';
  END IF;
  v_calendar:=md5('school-calendar:'||p_operation::text||':'||p_timezone)::uuid;
  INSERT INTO public.calendars(id,operation_id,name,timezone,owner_person_id)
  VALUES(v_calendar,p_operation,'School calendar',p_timezone,NULL)
  ON CONFLICT DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM public.calendars c WHERE c.id=v_calendar
      AND c.operation_id=p_operation AND c.timezone=p_timezone AND c.owner_person_id IS NULL) THEN
    RAISE EXCEPTION 'school calendar conflict' USING ERRCODE='23505';
  END IF;
  INSERT INTO public.calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
  VALUES(p_closure,v_calendar,btrim(p_name),'other',v_start,v_end,'scheduled');
  -- Cancel class sessions that start in the closure and have not begun, as
  -- instruction_change_occurrence does for one session.
  FOR r IN
    SELECT s.id AS session_id,e.id AS event_id
    FROM public.class_sessions s
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.classes cls ON cls.id=s.class_id
    JOIN public.deployments d ON d.id=cls.deployment_id
    WHERE d.operation_id=p_operation AND s.state='scheduled' AND e.state='scheduled'
      AND s.actual_start IS NULL AND e.starts_at>=v_start AND e.starts_at<v_end
      AND e.starts_at>now()
      AND NOT EXISTS(SELECT 1 FROM public.session_delivery_runs dr WHERE dr.session_id=s.id)
      AND NOT EXISTS(SELECT 1 FROM public.supervision_blocks b WHERE b.event_id=e.id)
    ORDER BY e.starts_at,s.id
    FOR UPDATE OF s,e
  LOOP
    UPDATE public.resource_reservations SET state='cancelled'
      WHERE resource_reservations.event_id=r.event_id AND state IN ('held','confirmed');
    UPDATE public.calendar_events SET state='cancelled' WHERE id=r.event_id;
    UPDATE public.class_sessions SET state='cancelled' WHERE id=r.session_id;
    DELETE FROM public.session_staff WHERE session_id=r.session_id;
    DELETE FROM public.session_participants WHERE session_id=r.session_id;
    v_cancelled:=v_cancelled+1;
  END LOOP;
  INSERT INTO public.operation_closures(id,operation_id,event_id,name,kind,starts_on,ends_on,
    declared_by,cancelled_sessions)
  VALUES(p_closure,p_operation,p_closure,btrim(p_name),p_kind,p_starts,p_ends,actor_id,v_cancelled);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'school_calendar.closure_declared','operation_closure',
    p_closure,clock_timestamp(),jsonb_build_object('operationId',p_operation,'kind',p_kind,
      'startsOn',p_starts,'endsOn',p_ends,'cancelledSessions',v_cancelled));
  RETURN QUERY SELECT p_closure,p_closure,v_cancelled;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_operation_closure(
  p_session uuid,p_digest text,p_closure uuid
) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; v_closure public.operation_closures%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO v_closure FROM public.operation_closures c WHERE c.id=p_closure FOR UPDATE;
  IF v_closure.id IS NULL THEN
    RAISE EXCEPTION 'closure not found' USING ERRCODE='02000';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session,p_digest,v_closure.operation_id,NULL,NULL,'write_catalog');
  IF v_closure.withdrawn_at IS NOT NULL THEN
    RETURN v_closure.withdrawn_at;
  END IF;
  UPDATE public.operation_closures SET withdrawn_at=clock_timestamp() WHERE id=p_closure
  RETURNING withdrawn_at INTO v_closure.withdrawn_at;
  UPDATE public.calendar_events SET state='cancelled' WHERE id=v_closure.event_id AND state='scheduled';
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'school_calendar.closure_withdrawn','operation_closure',
    p_closure,clock_timestamp(),jsonb_build_object('operationId',v_closure.operation_id));
  RETURN v_closure.withdrawn_at;
END $$;

-- ---------------------------------------------------------------------------
-- 2. School calendar read
-- ---------------------------------------------------------------------------

-- Periods overlapping the date range, parents before children by start date.
CREATE FUNCTION becomuna_auth.operation_school_calendar(
  p_operation uuid,p_from date,p_to date
) RETURNS TABLE(
  record_id uuid,parent_id uuid,record_kind text,name text,closure_kind text,
  starts_on date,ends_on date,cancelled_sessions integer,withdrawn_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF becomuna_auth.actor() IS NULL OR p_from IS NULL OR p_to IS NULL
    OR p_to<p_from OR p_to-p_from>800 THEN
    RAISE EXCEPTION 'invalid school calendar range' USING ERRCODE='23514';
  END IF;
  RETURN QUERY
  SELECT x.record_id,x.parent_id,x.record_kind,x.name,x.closure_kind,x.starts_on,x.ends_on,
    x.cancelled_sessions,x.withdrawn_at
  FROM (
    SELECT y.id AS record_id,NULL::uuid AS parent_id,'year'::text AS record_kind,y.name,
      NULL::text AS closure_kind,y.starts_on,y.ends_on,NULL::integer AS cancelled_sessions,
      NULL::timestamptz AS withdrawn_at,1 AS rank
    FROM public.academic_years y
    WHERE y.operation_id=p_operation AND y.starts_on<=p_to AND y.ends_on>=p_from
    UNION ALL
    SELECT t.id,t.year_id,'term',t.name,NULL,t.starts_on,t.ends_on,NULL,NULL,2
    FROM public.academic_terms t JOIN public.academic_years y ON y.id=t.year_id
    WHERE y.operation_id=p_operation AND t.starts_on<=p_to AND t.ends_on>=p_from
    UNION ALL
    SELECT g.id,g.term_id,'grading_period',g.title,NULL,g.starts_on,g.ends_on,NULL,NULL,3
    FROM public.grading_periods g
    JOIN public.academic_terms t ON t.id=g.term_id
    JOIN public.academic_years y ON y.id=t.year_id
    WHERE y.operation_id=p_operation AND g.starts_on<=p_to AND g.ends_on>=p_from
    UNION ALL
    SELECT c.id,NULL,'closure',c.name,c.kind,c.starts_on,c.ends_on,c.cancelled_sessions,c.withdrawn_at,4
    FROM public.operation_closures c
    WHERE c.operation_id=p_operation AND c.starts_on<=p_to AND c.ends_on>=p_from
  ) x
  ORDER BY x.starts_on,x.rank,x.name,x.record_id
  LIMIT 500;
END $$;

-- ---------------------------------------------------------------------------
-- 3. My Calendar: closures and due dates
-- ---------------------------------------------------------------------------

-- Published assignments with a due date issued to the person's current class
-- enrollments, at the latest revision issued to them.
CREATE FUNCTION becomuna_auth.person_assignment_due_dates(
  p_person uuid,p_start timestamptz,p_end timestamptz
) RETURNS TABLE(
  assignment_id uuid,class_id uuid,title text,due_at timestamptz,
  operation_id uuid,class_enrollment_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (a.id) a.id,a.class_id,a.title,rev.due_at,ce.operation_id,ce.id
  FROM public.class_enrollments ce
  JOIN public.assignment_recipients ar ON ar.class_enrollment_id=ce.id
  JOIN public.assignment_revisions rev ON rev.id=ar.assignment_revision_id
  JOIN public.assignments a ON a.id=rev.assignment_id AND a.class_id=ce.class_id
  WHERE ce.person_id=p_person AND ce.state='active'
    AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND a.state='published' AND rev.published_at IS NOT NULL
    AND rev.due_at IS NOT NULL AND rev.due_at>=p_start AND rev.due_at<p_end
    AND rev.revision=(
      SELECT max(r2.revision) FROM public.assignment_revisions r2
      JOIN public.assignment_recipients ar2 ON ar2.assignment_revision_id=r2.id
      WHERE r2.assignment_id=a.id AND ar2.class_enrollment_id=ce.id AND r2.published_at IS NOT NULL)
  ORDER BY a.id,ce.starts_at DESC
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
  ) entries
  ORDER BY 1
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- ---------------------------------------------------------------------------
-- 4. Workspace calendar: closures and due dates
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.workspace_calendar_range(
  p_operation uuid,p_start timestamptz,p_end timestamptz,
  p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
  row_key uuid,record_id uuid,event_id uuid,source_kind text,class_id uuid,
  delivery_mode text,title text,record_state text,starts_at timestamptz,ends_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF v_actor IS NULL OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
    OR p_end-p_start>interval '186 days' THEN
    RAISE EXCEPTION 'invalid workspace calendar range' USING ERRCODE='23514';
  END IF;
  RETURN QUERY
  WITH sessions AS (
    SELECT s.id AS record_id,e.id AS event_id,s.class_id,s.delivery_mode,e.title,s.state,
      e.starts_at,e.ends_at,
      CASE
        WHEN EXISTS(SELECT 1 FROM public.class_enrollments ce
          WHERE ce.class_id=s.class_id AND ce.person_id=v_actor AND ce.operation_id=p_operation
            AND ce.state IN ('active','pending','completed','withdrawn','transferred')
            AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)) THEN 'learning'
        WHEN EXISTS(SELECT 1 FROM public.class_staff_assignments a
          WHERE a.class_id=s.class_id AND a.person_id=v_actor
            AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)) THEN 'teaching'
        WHEN EXISTS(SELECT 1 FROM public.session_staff ss
          WHERE ss.session_id=s.id AND ss.person_id=v_actor AND ss.role='facilitator') THEN 'facilitation'
      END AS source_kind
    FROM public.class_sessions s
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.classes cls ON cls.id=s.class_id
    JOIN public.deployments d ON d.id=cls.deployment_id
    WHERE d.operation_id=p_operation AND e.starts_at<p_end AND e.ends_at>p_start
  ), entries AS (
    SELECT md5('workspace-calendar:session:'||x.record_id::text)::uuid AS row_key,x.record_id,x.event_id,
      x.source_kind,x.class_id,x.delivery_mode,x.title,x.state AS record_state,x.starts_at,x.ends_at
    FROM sessions x WHERE x.source_kind IS NOT NULL
    UNION ALL
    SELECT md5('workspace-calendar:conference:'||b.id::text)::uuid,b.id,e.id,'conference',NULL::uuid,
      NULL::text,coalesce(sr.title,e.title),b.state,e.starts_at,e.ends_at
    FROM public.conference_bookings b
    JOIN public.conference_slots cs ON cs.id=b.slot_id
    JOIN public.conference_series sr ON sr.id=cs.series_id
    JOIN public.calendar_events e ON e.id=cs.event_id
    WHERE sr.operation_id=p_operation AND e.starts_at<p_end AND e.ends_at>p_start
      AND (b.booker_id=v_actor OR b.learner_id=v_actor
        OR (sr.organizer_id=v_actor AND b.state IN ('booked','completed','no_show')))
    UNION ALL
    SELECT md5('workspace-calendar:supervision:'||st.id::text)::uuid,st.id,e.id,'supervision',NULL::uuid,
      NULL::text,coalesce(sp.name,e.title),
      CASE WHEN st.released_at IS NULL THEN 'assigned' ELSE 'released' END,e.starts_at,e.ends_at
    FROM public.supervision_staff st
    JOIN public.supervision_blocks bl ON bl.id=st.block_id
    JOIN public.calendar_events e ON e.id=bl.event_id
    LEFT JOIN public.spaces sp ON sp.id=bl.space_id
    WHERE bl.operation_id=p_operation AND st.person_id=v_actor
      AND e.starts_at<p_end AND e.ends_at>p_start
    UNION ALL
    SELECT md5('workspace-calendar:closure:'||cl.id::text)::uuid,cl.id,e.id,'closure',NULL::uuid,
      NULL::text,cl.name,cl.kind,e.starts_at,e.ends_at
    FROM public.operation_closures cl
    JOIN public.calendar_events e ON e.id=cl.event_id
    WHERE cl.operation_id=p_operation AND cl.withdrawn_at IS NULL
      AND e.starts_at<p_end AND e.ends_at>p_start
    UNION ALL
    SELECT md5('workspace-calendar:due:'||dd.assignment_id::text)::uuid,dd.assignment_id,NULL::uuid,
      'due',dd.class_id,NULL::text,dd.title,'published',dd.due_at,dd.due_at
    FROM becomuna_auth.person_assignment_due_dates(v_actor,p_start,p_end) dd
    WHERE dd.operation_id=p_operation
  )
  SELECT r.row_key,r.record_id,r.event_id,r.source_kind,r.class_id,r.delivery_mode,r.title,
    r.record_state,r.starts_at,r.ends_at
  FROM entries r
  WHERE p_after IS NULL OR r.row_key>p_after
  ORDER BY r.row_key
  LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- ---------------------------------------------------------------------------
-- 5. Due-date reminders
-- ---------------------------------------------------------------------------

-- One in-app reminder per learner, assignment and due time, sent from 24 to 21
-- hours before the due time; an assignment due sooner when issued is not
-- reminded late. Returns how many were issued; replays issue nothing.
CREATE FUNCTION becomuna_auth.issue_assignment_due_reminders(p_limit integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_due record; v_count integer:=0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  FOR v_due IN
    SELECT DISTINCT ON (a.id,ce.person_id) a.id AS assignment_id,a.class_id,ce.person_id,rev.due_at,
      md5('assignment-due-reminder:'||a.id::text||':'||extract(epoch FROM rev.due_at)::text||':'||
        ce.person_id::text)::uuid AS reminder_id
    FROM public.class_enrollments ce
    JOIN public.assignment_recipients ar ON ar.class_enrollment_id=ce.id
    JOIN public.assignment_revisions rev ON rev.id=ar.assignment_revision_id
    JOIN public.assignments a ON a.id=rev.assignment_id AND a.class_id=ce.class_id
    WHERE ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND a.state='published' AND rev.published_at IS NOT NULL
      AND rev.due_at>now()+interval '21 hours' AND rev.due_at<=now()+interval '1 day'
      AND rev.revision=(
        SELECT max(r2.revision) FROM public.assignment_revisions r2
        JOIN public.assignment_recipients ar2 ON ar2.assignment_revision_id=r2.id
        WHERE r2.assignment_id=a.id AND ar2.class_enrollment_id=ce.id AND r2.published_at IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM public.notifications n
        WHERE n.id=md5('assignment-due-reminder:'||a.id::text||':'||extract(epoch FROM rev.due_at)::text||':'||
          ce.person_id::text)::uuid)
    ORDER BY a.id,ce.person_id,rev.due_at
    LIMIT p_limit
  LOOP
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_due.reminder_id,v_due.person_id,'reminder',jsonb_build_object(
      'source','assignment_due',
      'lead','P1D',
      'assignmentId',v_due.assignment_id::text,
      'classId',v_due.class_id::text,
      'dueAt',to_char(v_due.due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')),'unread')
    ON CONFLICT(id) DO NOTHING;
    IF FOUND THEN v_count:=v_count+1; END IF;
  END LOOP;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.declare_operation_closure(uuid,text,uuid,uuid,text,text,date,date,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_operation_closure(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.operation_school_calendar(uuid,date,date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.person_assignment_due_dates(uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.issue_assignment_due_reminders(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.declare_operation_closure(uuid,text,uuid,uuid,text,text,date,date,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_operation_closure(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.operation_school_calendar(uuid,date,date) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_assignment_due_reminders(integer) TO becomuna_communications_worker;

-- ---------------------------------------------------------------------------
-- 6. Notification vocabulary for due-date reminders
-- ---------------------------------------------------------------------------

-- As 0128 with assignment due-date reminders added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      END
  END
$$;

-- As 0128 with assignment due-date reminders added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;

-- As 0120 with assignment due-date reminders added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;
