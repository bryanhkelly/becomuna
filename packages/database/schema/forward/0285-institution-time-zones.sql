-- 0285-institution-time-zones: days and clock times follow the place they
-- belong to, not the database's UTC day.
-- 1. One rule for the zone of an event and for the day at an institution.
-- 2. The signed-in person's workspace can say its own time zone, and the
--    workspace calendar the zone of each entry.
-- 3. Four existing functions follow the rule: a class placed on consecutive
--    days keeps its clock time when clocks change and is never put on a
--    person's own calendar; the attendance summary knows which days have begun
--    at the program's sites; a new diploma carries the institution's date; and
--    calendars name the zone of the room's site.
-- Functions only. No table changes and no stored row is read again or
-- rewritten when it is applied.

-- ---------------------------------------------------------------------------
-- 1. Which zone decides
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.operation_local_date(p_operation uuid,p_at timestamptz)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT (p_at AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date
$$;
COMMENT ON FUNCTION becomuna_auth.operation_local_date(uuid,timestamptz) IS
  'The calendar day at the institution at a moment. Deadlines and records of a program use it, never current_date.';

-- A program in several regions: a day has begun once it has at one site.
CREATE FUNCTION becomuna_auth.operation_latest_date(p_operation uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT greatest(becomuna_auth.operation_local_date(p_operation,now()),
    (SELECT max((now() AT TIME ZONE s.timezone)::date)
     FROM operation_sites os JOIN sites s ON s.id=os.site_id
     WHERE os.operation_id=p_operation AND s.kind='physical'
       AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())))
$$;

-- The rule attendance_notice_schedule already uses for a session's day. A
-- community event keeps the zone its organizer gave it.
CREATE FUNCTION becomuna_auth.event_time_zone(p_event uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(
    (SELECT min(s.timezone) FROM resource_reservations rr
       JOIN spaces sp ON sp.id=rr.space_id JOIN sites s ON s.id=sp.site_id
     WHERE rr.event_id=e.id AND e.kind<>'community_event'
       AND rr.state IN ('confirmed','released') AND s.kind='physical' AND sp.kind<>'virtual'
     HAVING count(DISTINCT s.id)=1),
    c.timezone)
  FROM calendar_events e JOIN calendars c ON c.id=e.calendar_id WHERE e.id=p_event
$$;
REVOKE ALL ON FUNCTION becomuna_auth.operation_local_date(uuid,timestamptz),
  becomuna_auth.operation_latest_date(uuid),becomuna_auth.event_time_zone(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. What the application reads
-- ---------------------------------------------------------------------------
-- The zone of the workspace the signed-in person works in: the site's when the
-- workspace is one site, else the program's, else the organization's. Null for
-- a workspace that is not theirs.
CREATE FUNCTION becomuna_auth.workspace_time_zone(p_organization uuid,p_operation uuid,p_site uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE
    WHEN p_site IS NOT NULL THEN (SELECT s.timezone FROM sites s WHERE s.id=p_site)
    WHEN p_operation IS NOT NULL THEN becomuna_auth.school_office_timezone(p_operation)
    ELSE (SELECT o.settings_timezone FROM organizations o WHERE o.id=p_organization) END
  WHERE EXISTS (SELECT 1 FROM becomuna_auth.actor_workspaces() w
      WHERE w.organization_id=p_organization
        AND (p_operation IS NULL OR w.operation_id IS NULL OR w.operation_id=p_operation)
        AND (p_site IS NULL OR w.site_id IS NULL OR w.site_id=p_site))
    AND (p_operation IS NULL OR EXISTS (SELECT 1 FROM operations o
      WHERE o.id=p_operation AND o.operator_id=p_organization))
    AND (p_site IS NULL OR EXISTS (SELECT 1 FROM sites s WHERE s.id=p_site AND (s.owner_id=p_organization
      OR EXISTS (SELECT 1 FROM operation_sites os JOIN operations o ON o.id=os.operation_id
        WHERE os.site_id=s.id AND o.operator_id=p_organization))))
$$;

-- workspace_calendar_range, and the zone of each entry. That function decides
-- who may read and what.
CREATE FUNCTION becomuna_auth.workspace_calendar_entries(
  p_operation uuid,p_start timestamptz,p_end timestamptz,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(row_key uuid,record_id uuid,event_id uuid,source_kind text,class_id uuid,delivery_mode text,
  title text,record_state text,starts_at timestamptz,ends_at timestamptz,timezone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT r.row_key,r.record_id,r.event_id,r.source_kind,r.class_id,r.delivery_mode,r.title,r.record_state,
    r.starts_at,r.ends_at,
    CASE WHEN r.event_id IS NULL THEN becomuna_auth.school_office_timezone(p_operation)
      ELSE becomuna_auth.event_time_zone(r.event_id) END
  FROM becomuna_auth.workspace_calendar_range(p_operation,p_start,p_end,p_limit,p_after) r
  ORDER BY r.row_key
$$;
REVOKE ALL ON FUNCTION becomuna_auth.workspace_time_zone(uuid,uuid,uuid),
  becomuna_auth.workspace_calendar_entries(uuid,timestamptz,timestamptz,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.workspace_time_zone(uuid,uuid,uuid),
  becomuna_auth.workspace_calendar_entries(uuid,timestamptz,timestamptz,integer,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Sessions on consecutive days keep their clock time
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.place_class(p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text, p_capacity integer, p_starts timestamp with time zone, p_ends timestamp with time zone, p_session_count integer, p_session_ids uuid[], p_event_ids uuid[])
 RETURNS TABLE(class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  dep deployments%ROWTYPE;
  calendar_id uuid;
  v_zone text;
  existing classes%ROWTYPE;
  placed integer;
  i integer;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
  IF dep.state <> 'active' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'class placement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF becomuna_auth.operating_authorization_for(dep.operation_id, dep.id) IS NULL THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_delivery_mode = 'self_paced' THEN
    IF p_session_count <> 0 OR cardinality(p_session_ids) <> 0 OR cardinality(p_event_ids) <> 0 THEN
      RAISE EXCEPTION 'self-paced class has no sessions' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p_delivery_mode NOT IN ('onsite', 'online_live', 'blended', 'facilitated')
     OR p_session_count < 1
     OR cardinality(p_session_ids) <> p_session_count
     OR cardinality(p_event_ids) <> p_session_count
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  ELSE
    -- The organization's calendar in the program's own time zone, when it has
    -- one. A person's calendar never holds a class.
    v_zone := becomuna_auth.school_office_timezone(dep.operation_id);
    SELECT c.id, c.timezone INTO calendar_id, v_zone FROM calendars c
    WHERE c.operation_id = dep.operation_id AND c.owner_person_id IS NULL
    ORDER BY (c.timezone = v_zone) DESC, c.id LIMIT 1;
    -- Days are counted on that calendar's clock, so a class at 3 PM stays at
    -- 3 PM when clocks change.
    IF calendar_id IS NOT NULL
       AND ((p_starts AT TIME ZONE v_zone) + (p_session_count - 1) * interval '1 day') AT TIME ZONE v_zone
         + interval '1 hour' > p_ends THEN
      RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  -- Class scope identity is not an access grant; create it atomically with placement.
  INSERT INTO entity_refs(id,kind,class_id)
  VALUES(gen_random_uuid(),'class',p_class)
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT count(*) INTO placed FROM class_sessions WHERE class_id = p_class;
  IF placed <> 0 AND placed <> p_session_count THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_session_count > 0 AND placed = 0 THEN
    IF calendar_id IS NULL THEN
      RAISE EXCEPTION 'operation calendar is required' USING ERRCODE = 'check_violation';
    END IF;
    FOR i IN 1..p_session_count LOOP
      INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state)
      VALUES (
        p_event_ids[i], calendar_id, p_title || ' session ' || i, 'instruction',
        ((p_starts AT TIME ZONE v_zone) + (i - 1) * interval '1 day') AT TIME ZONE v_zone,
        ((p_starts AT TIME ZONE v_zone) + (i - 1) * interval '1 day') AT TIME ZONE v_zone + interval '1 hour',
        'scheduled'
      );
      INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
      VALUES (p_session_ids[i], p_class, p_delivery_mode, p_event_ids[i], 'scheduled');
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT p_class, dep.id, p_delivery_mode, p_session_count, 'active'::text, p_capacity;
END $function$;

-- ---------------------------------------------------------------------------
-- 4. Attendance days that have begun at the sites
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.attendance_period_summary(p_operation uuid, p_from date, p_to date)
 RETURNS TABLE(attendance_date date, expected bigint, marked bigint, unmarked bigint, present bigint, late bigint, partial bigint, absent bigint, excused bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_latest date:=becomuna_auth.operation_latest_date(p_operation);
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>30 OR p_to>greatest(current_date,v_latest)
 THEN RAISE EXCEPTION 'select at most 31 historical/current days' USING ERRCODE='check_violation'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF NOT becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance')
 THEN RAISE EXCEPTION 'operation-wide attendance reporting requires explicit authority' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT p_from+g.n,count(r.enrollment_id),count(r.attendance_id),
  count(r.enrollment_id) FILTER(WHERE r.attendance_id IS NULL),
  count(*) FILTER(WHERE r.attendance_state='present'),count(*) FILTER(WHERE r.attendance_state='late'),
  count(*) FILTER(WHERE r.attendance_state='partial'),count(*) FILTER(WHERE r.attendance_state='absent'),
  count(*) FILTER(WHERE r.attendance_state='excused')
 FROM generate_series(0,p_to-p_from) g(n)
 LEFT JOIN LATERAL becomuna_auth.expected_daily_attendance_rows(p_operation,p_from+g.n) r
  -- Nobody is expected on a day that has not begun at any of the sites.
  ON p_from+g.n<=v_latest
 GROUP BY g.n ORDER BY g.n;
END $function$;

-- ---------------------------------------------------------------------------
-- 5. The date on a new diploma. Otherwise unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.issue_diploma(p_session uuid, p_digest text, p_issuance uuid, p_student uuid, p_decision uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid; student academic_student_records%ROWTYPE; decision graduation_decisions%ROWTYPE;
        capability operation_capabilities%ROWTYPE; existing academic_record_issuances%ROWTYPE;
BEGIN
  SELECT * INTO student FROM academic_student_records WHERE id = p_student FOR UPDATE;
  SELECT * INTO decision FROM graduation_decisions WHERE id = p_decision;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, decision.operation_id, NULL, NULL, 'issue_academic_record');
  IF student.id IS NULL OR decision.id IS NULL OR decision.student_record_id <> student.id
     OR decision.decision <> 'approved' OR NOT decision.is_current THEN
    RAISE EXCEPTION 'diploma needs a current approved graduation decision' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM academic_record_issuances WHERE id = p_issuance;
  IF FOUND THEN
    IF existing.student_record_id IS DISTINCT FROM p_student OR existing.kind <> 'diploma'
       OR existing.snapshot->>'decisionId' IS DISTINCT FROM p_decision::text THEN
      RAISE EXCEPTION 'diploma payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM academic_record_issuances i
    WHERE i.student_record_id = p_student AND i.kind = 'diploma'
      AND i.snapshot->>'decisionId' = p_decision::text
      AND becomuna_auth.school_ops_issuance_current(i.id)
  ) THEN
    RAISE EXCEPTION 'diploma is already issued' USING ERRCODE='unique_violation';
  END IF;
  SELECT * INTO capability FROM operation_capabilities
    WHERE operation_id = decision.operation_id
      AND capability_code = 'institutional_academic_record' AND enabled
    LIMIT 1;
  IF capability.id IS NULL THEN
    RAISE EXCEPTION 'diploma issue unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO academic_record_issuances(
    id, student_record_id, issuer_id, operation_id, operation_capability_id,
    capability_code, capability_enabled, kind, snapshot, issued_at
  ) VALUES (
    p_issuance, student.id, student.institution_id,
    decision.operation_id, capability.id, 'institutional_academic_record', true, 'diploma',
    jsonb_build_object('studentNumber', student.student_number, 'decisionId', decision.id, 'issuedBy', actor_id,
      'studentName', (SELECT concat_ws(' ', p.given_name, p.family_name) FROM persons p WHERE p.id = student.person_id),
      'issuerName', (SELECT coalesce(o.legal_name, o.name) FROM organizations o WHERE o.id = student.institution_id),
      'graduatedOn', becomuna_auth.operation_local_date(decision.operation_id, decision.decided_at)),
    clock_timestamp()
  );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'diploma.issued', 'academic_record_issuance', p_issuance,
          clock_timestamp(), jsonb_build_object('decisionId', p_decision));
  RETURN p_issuance;
END $function$;

-- ---------------------------------------------------------------------------
-- 6. Calendars name the zone of the place. Otherwise unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.my_family_calendar(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS TABLE(row_id uuid, class_id uuid, title text, record_state text, operation_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, timezone text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT md5('family-calendar:'||d.dependent_id::text||':'||e.id::text)::uuid,s.class_id,
    d.display_name||': '||e.title,e.state,d.operation_id,e.starts_at,e.ends_at,becomuna_auth.event_time_zone(e.id)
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
    becomuna_auth.school_office_timezone(d.operation_id)
  FROM becomuna_auth.calendar_family_dependents('gradebook') d
  CROSS JOIN LATERAL becomuna_auth.person_assignment_due_dates(d.dependent_id,p_start,p_end) dd
  WHERE dd.operation_id=d.operation_id
    AND NOT becomuna_auth.calendar_person_is_adult(d.dependent_id,d.operation_id,dd.due_at,'UTC')
$function$;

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
