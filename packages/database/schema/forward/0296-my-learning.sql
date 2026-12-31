-- 0296-my-learning: what a learner needs when they open My Learning, in one
-- read across every school they learn at.
-- 1. Where a learner last was in a class: the lesson activity and the
--    assignment they opened. Private to them. One new table.
-- 2. The rule for assignments a learner still has to hand in moves out of
--    personal_work_rows into a function of its own, so My Work and My Learning
--    say the same. My Work answers as before.
-- 3. One read of the person's classes, dates, work and awards. Program
--    progress is not here: program_pathway_items is its only source.
-- 4. Someone who left every program still has their learning history, so the
--    learner pages stay open to them. The pages show only their own records.
-- Changes no existing row.

CREATE TABLE public.learner_class_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  class_enrollment_id uuid NOT NULL REFERENCES public.class_enrollments(id),
  activity_id uuid REFERENCES public.activities(id),
  activity_opened_at timestamptz,
  assignment_id uuid REFERENCES public.assignments(id),
  assignment_opened_at timestamptz,
  CONSTRAINT learner_class_positions_class_enrollment_id_key UNIQUE (class_enrollment_id),
  CONSTRAINT learner_class_positions_activity_check CHECK ((activity_id IS NULL) = (activity_opened_at IS NULL)),
  CONSTRAINT learner_class_positions_assignment_check CHECK ((assignment_id IS NULL) = (assignment_opened_at IS NULL)),
  CONSTRAINT learner_class_positions_opened_check CHECK (num_nonnulls(activity_id, assignment_id) >= 1)
);
COMMENT ON TABLE public.learner_class_positions IS 'The lesson activity and assignment a learner last opened in a class';
CREATE INDEX learner_class_positions_activity_idx ON public.learner_class_positions (activity_id);
CREATE INDEX learner_class_positions_assignment_idx ON public.learner_class_positions (assignment_id);
ALTER TABLE public.learner_class_positions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.learner_class_positions FROM PUBLIC, becomuna_app;

-- Remembers what the signed-in learner opened in a class they are in. It is
-- not evidence of study or completion.
CREATE FUNCTION becomuna_auth.record_learning_position(
  p_session uuid, p_digest text, p_class uuid, p_activity uuid, p_assignment uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_enrollment uuid; v_operation uuid;
BEGIN
  IF num_nonnulls(p_activity, p_assignment) <> 1 THEN
    RAISE EXCEPTION 'name one activity or assignment' USING ERRCODE = 'check_violation';
  END IF;
  SELECT ce.id, ce.operation_id INTO v_enrollment, v_operation FROM enrollments en
  JOIN class_enrollments ce ON ce.enrollment_id = en.id AND ce.person_id = en.person_id
  WHERE en.person_id = v_actor AND ce.class_id = p_class AND ce.state = 'active'
    AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
  ORDER BY ce.starts_at DESC, ce.id LIMIT 1;
  IF v_enrollment IS NULL
    OR (p_activity IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM activities a JOIN lessons l ON l.id = a.lesson_id JOIN course_units u ON u.id = l.unit_id
      JOIN course_adoptions ca ON ca.course_version_id = u.course_version_id
      JOIN class_curriculum_adoptions cca ON cca.adoption_id = ca.id AND cca.class_id = p_class
        AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
      WHERE a.id = p_activity AND becomuna_auth.curriculum_adoption_accessible(ca.id, v_operation)))
    OR (p_assignment IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM assignments a JOIN assignment_revisions r ON r.assignment_id = a.id AND r.published_at <= now()
      JOIN assignment_recipients ar ON ar.assignment_revision_id = r.id AND ar.class_enrollment_id = v_enrollment
      WHERE a.id = p_assignment AND a.class_id = p_class AND a.state <> 'withdrawn')) THEN
    RAISE EXCEPTION 'learning position is unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO learner_class_positions AS p (class_enrollment_id, activity_id, activity_opened_at, assignment_id, assignment_opened_at)
  VALUES (v_enrollment, p_activity, CASE WHEN p_activity IS NOT NULL THEN clock_timestamp() END,
    p_assignment, CASE WHEN p_assignment IS NOT NULL THEN clock_timestamp() END)
  ON CONFLICT (class_enrollment_id) DO UPDATE SET
    activity_id = coalesce(excluded.activity_id, p.activity_id),
    activity_opened_at = coalesce(excluded.activity_opened_at, p.activity_opened_at),
    assignment_id = coalesce(excluded.assignment_id, p.assignment_id),
    assignment_opened_at = coalesce(excluded.assignment_opened_at, p.assignment_opened_at);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_learning_position(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_learning_position(uuid,text,uuid,uuid,uuid) TO becomuna_app;

-- Assignments with a due date that still ask something of a learner in the
-- classes they are in now: due by p_until, missed since p_missed_since, sent
-- back, or opened again for them. Sent work is done unless the teacher
-- returned it; work with a released result, or excused, asks for nothing more.
CREATE FUNCTION becomuna_auth.learner_assignment_work(
  p_person uuid, p_missed_since timestamptz, p_until timestamptz
) RETURNS TABLE (
  assignment_id uuid, class_id uuid, class_enrollment_id uuid, operation_id uuid,
  title text, class_title text, need text, due_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH assigned AS (
    SELECT a.*,ar.id AS recipient_id,rev.id AS revision_id,o.submit_by,
      (SELECT s.state FROM submissions s JOIN assignment_recipients r2 ON r2.id=s.recipient_id
        JOIN assignment_revisions v2 ON v2.id=r2.assignment_revision_id
        LEFT JOIN LATERAL (SELECT x.submitted_at FROM submission_revisions x WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
        WHERE v2.assignment_id=a.assignment_id AND r2.class_enrollment_id=a.class_enrollment_id
          AND s.state IN ('submitted','reviewed','returned')
        ORDER BY sr.submitted_at DESC NULLS LAST,s.attempt_no DESC LIMIT 1) AS sent
    FROM becomuna_auth.person_assignment_due_dates(p_person,p_missed_since-interval '386 days',p_until) a
    JOIN LATERAL (SELECT r.* FROM assignment_revisions r JOIN assignment_recipients rr ON rr.assignment_revision_id=r.id
      WHERE r.assignment_id=a.assignment_id AND rr.class_enrollment_id=a.class_enrollment_id AND r.published_at IS NOT NULL
      ORDER BY r.revision DESC LIMIT 1) rev ON true
    JOIN assignment_recipients ar ON ar.assignment_revision_id=rev.id AND ar.class_enrollment_id=a.class_enrollment_id
    LEFT JOIN work_reopenings o ON o.id=becomuna_auth.open_reopening(ar.id)
    WHERE NOT EXISTS (SELECT 1 FROM gradebook_items i JOIN evaluations e ON e.item_id=i.id AND e.class_enrollment_id=a.class_enrollment_id
        JOIN LATERAL (SELECT v.disposition FROM evaluation_revisions v WHERE v.evaluation_id=e.id AND v.released_at IS NOT NULL
          ORDER BY v.revision DESC LIMIT 1) h ON h.disposition<>'missing'
        WHERE i.assignment_id=a.assignment_id AND i.administration_key='none' AND o.id IS NULL)
  ), judged AS (
    SELECT a.*,CASE
      WHEN a.submit_by IS NOT NULL THEN 'reopened'
      WHEN a.sent IN ('submitted','reviewed') THEN NULL
      WHEN a.due_at<p_missed_since THEN NULL
      WHEN a.sent='returned' THEN 'returned'
      WHEN a.due_at>=now() THEN 'due'
      WHEN becomuna_auth.assigned_work_is_missing(a.revision_id,a.class_enrollment_id,a.due_at,g.days) THEN 'missing'
      WHEN a.due_at+make_interval(days=>g.days)>=now() THEN 'past_due' END AS need
    FROM assigned a CROSS JOIN LATERAL (SELECT coalesce((
      SELECT (becomuna_auth.complete_grading_settings(v.rules)->>'missingGraceDays')::integer
      FROM class_grading_policies b JOIN grading_policy_versions v ON v.id=b.policy_version_id
      WHERE b.class_id=a.class_id
      ORDER BY (b.valid_from<=now() AND (b.valid_to IS NULL OR b.valid_to>now())) DESC,b.valid_from DESC LIMIT 1),0) AS days) g
  )
  SELECT j.assignment_id,j.class_id,j.class_enrollment_id,j.operation_id,j.title,c.title,j.need,coalesce(j.submit_by,j.due_at)
  FROM judged j JOIN classes c ON c.id=j.class_id WHERE j.need IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.learner_assignment_work(uuid,timestamptz,timestamptz) FROM PUBLIC;

-- As 0273, with the assignment rule above.
CREATE OR REPLACE FUNCTION becomuna_auth.personal_work_rows(
  p_session uuid, p_digest text, p_operation uuid,
  p_today date, p_day_start timestamptz, p_day_end timestamptz
) RETURNS TABLE(
  item_key text, kind text, role text, record_id uuid, title text, context text,
  person_id uuid, state text, amount integer, total integer,
  due_at timestamptz, due_on date, since timestamptz,
  operation_id uuid, class_id uuid, deployment_id uuid, site_id uuid, launch_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
  v_operations uuid[];
BEGIN
  -- Class pages open inside the selected workspace, or anywhere without one.
  SELECT coalesce(array_agg(o.id),'{}') INTO v_operations FROM operations o
  WHERE o.status='active' AND (p_operation IS NULL OR o.id=p_operation) AND (v_organization IS NULL OR (
    o.operator_id=v_organization AND (coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true'
      OR o.id::text=ANY(string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids',true),''),',')))));

  -- Assignments due in the next two weeks, missed in the last two, or opened
  -- again for this learner. Sent work is done unless the teacher returned it;
  -- work with a released result, or excused, asks for nothing more.
  RETURN QUERY
  SELECT 'assignments:'||w.assignment_id,'assignments','learner',w.assignment_id,w.title,w.class_title,NULL::uuid,w.need,NULL::integer,NULL::integer,
    w.due_at,NULL::date,NULL::timestamptz,w.operation_id,w.class_id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM becomuna_auth.learner_assignment_work(v_actor,p_day_start-interval '14 days',p_day_end+interval '14 days') w
  WHERE w.operation_id=ANY(v_operations);

  -- Applications by the person or for their child: a question to answer, an
  -- offer to accept or decline while it is open, or a draft to finish.
  RETURN QUERY
  WITH mine AS (
    SELECT a.*,d.name,d.operation_id,offer.expires_at,CASE
      WHEN a.state IN ('submitted','under_review') AND EXISTS (SELECT 1 FROM admission_application_review_items i
        WHERE i.application_id=a.id AND i.item_kind='information_request' AND i.state='open') THEN 'information'
      WHEN offer.id IS NOT NULL THEN 'offer' WHEN a.state='draft' THEN 'draft' END AS need
    FROM applications a JOIN deployments d ON d.id=a.deployment_id
    LEFT JOIN LATERAL (
      SELECT x.id,x.decision FROM admission_decisions x WHERE x.application_id=a.id ORDER BY x.decided_at DESC,x.id DESC LIMIT 1
    ) decision ON true
    LEFT JOIN LATERAL (
      SELECT latest.* FROM (SELECT o.* FROM admission_offers o WHERE o.decision_id=decision.id AND decision.decision='admit'
        ORDER BY o.created_at DESC,o.id DESC LIMIT 1) latest
      WHERE latest.state='pending' AND (latest.expires_at IS NULL OR latest.expires_at>now())
    ) offer ON true
    WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id)
  )
  SELECT 'my-applications:'||m.id,'my-applications',CASE WHEN m.person_id=v_actor THEN 'learner' ELSE 'guardian' END,m.id,m.name,NULL::text,
    m.person_id,m.need,NULL::integer,NULL::integer,CASE WHEN m.need='offer' THEN m.expires_at END,NULL::date,
    coalesce(m.submitted_at,m.created_at),m.operation_id,NULL::uuid,m.deployment_id,NULL::uuid,NULL::uuid
  FROM mine m WHERE m.need IS NOT NULL;

  RETURN QUERY
  SELECT 'field-trips:'||p.id,'field-trips',CASE WHEN e.person_id=v_actor THEN 'learner' ELSE 'guardian' END,p.id,
    coalesce(t.title,ev.title),t.destination,e.person_id,NULL::text,NULL::integer,NULL::integer,ev.starts_at,NULL::date,p.created_at,
    t.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM field_trip_participants p JOIN field_trips t ON t.id=p.trip_id JOIN calendar_events ev ON ev.id=t.event_id
  JOIN enrollments e ON e.id=p.enrollment_id
  WHERE t.state='authorized' AND p.state='invited' AND ev.starts_at>now()
    AND becomuna_auth.school_ops_may_consent(e.person_id,t.operation_id);

  RETURN QUERY
  SELECT 'family-course-changes:'||r.id,'family-course-changes','guardian',r.id,c.title,NULL::text,r.learner_id,r.kind,NULL::integer,NULL::integer,
    NULL::timestamptz,NULL::date,r.created_at,r.operation_id,r.class_id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM course_change_requests r JOIN classes c ON c.id=r.class_id
  WHERE r.state='open' AND r.guardian_state='pending' AND becomuna_auth.school_ops_guardian(r.learner_id);

  -- Someone under 18 can answer neither of these.
  IF NOT becomuna_auth.declared_minor(v_actor) THEN
    RETURN QUERY
    SELECT 'guardian-requests:'||r.request_id,'guardian-requests','guardian',r.request_id,r.given_name,NULL::text,NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,r.created_at,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM becomuna_auth.my_guardian_requests() r;
    RETURN QUERY
    SELECT 'program-approvals:'||a.id,'program-approvals','guardian',a.id,d.name,NULL::text,a.person_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,a.created_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
    FROM program_approvals a JOIN deployments d ON d.id=a.deployment_id
    WHERE a.decision IS NULL AND a.person_id<>v_actor AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id);
  END IF;

  -- Study groups a child is in or invited to, with no decision recorded yet.
  RETURN QUERY
  SELECT 'study-groups:'||m.id,'study-groups','guardian',g.id,g.title,c.title,ce.person_id,NULL::text,NULL::integer,NULL::integer,
    NULL::timestamptz,NULL::date,m.created_at,ce.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM guardian_authorities ga JOIN class_enrollments ce ON ce.person_id=ga.dependent_id
  JOIN enrollments e ON e.id=ce.enrollment_id JOIN study_group_members m ON m.class_enrollment_id=ce.id
  JOIN study_groups g ON g.id=m.group_id JOIN classes c ON c.id=g.class_id
  JOIN consent_scopes cs ON cs.id=g.guardian_consent_scope_id
  JOIN entity_refs er ON er.id=cs.scope_id AND er.kind='class' AND er.class_id=g.class_id
  JOIN operations op ON op.id=ce.operation_id AND op.operator_id=cs.controller_id
  WHERE ga.guardian_id=v_actor AND ga.scope @> '{"instruction":true}'::jsonb AND ga.revoked_at IS NULL
    AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
    AND ce.operation_id=ANY(v_operations) AND g.state='active' AND m.state IN ('active','invited')
    AND cs.purpose='study_group_participation' AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id)
    AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
    AND NOT EXISTS (SELECT 1 FROM consents h WHERE h.subject_id=ce.person_id AND h.consent_scope_id=cs.id AND h.is_current)
    AND NOT becomuna_auth.study_group_participation_allowed(g.id,ce.id)
  GROUP BY m.id,g.id,g.title,c.title,ce.person_id,m.created_at,ce.operation_id,c.id;

  RETURN QUERY
  SELECT 'role-invitations:'||ra.id,'role-invitations','invitee',ra.id,r.name,o.name,NULL::uuid,NULL::text,NULL::integer,NULL::integer,
    NULL::timestamptz,NULL::date,ra.created_at,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM role_assignments ra JOIN roles r ON r.id=ra.role_id JOIN entity_refs er ON er.id=ra.scope_id
  JOIN organizations o ON o.id=becomuna_auth.organization_of_ref(er.id) AND o.status='active'
  WHERE ra.person_id=v_actor AND ra.valid_from='infinity'::timestamptz AND ra.revoked_at IS NULL
    AND (ra.valid_to IS NULL OR ra.valid_to>now()) AND er.kind IN ('organization','operation','site','network','class');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_work_rows(uuid,text,uuid,date,timestamptz,timestamptz) FROM PUBLIC;

-- The signed-in person's learning at every school. Lists hold their first
-- entries and say how many there are; the totals count everything.
CREATE FUNCTION becomuna_auth.my_learning_summary(p_session uuid, p_digest text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_result jsonb;
BEGIN
  WITH placed AS MATERIALIZED (
    -- Every time the person was placed in a class, and the one that counts:
    -- the live one, else a completed one, else the latest.
    SELECT ce.*, row_number() OVER (PARTITION BY ce.class_id ORDER BY
      array_position(ARRAY['active','pending','completed','transferred','withdrawn','cancelled'], ce.state), ce.starts_at DESC, ce.id) AS choice
    FROM enrollments en JOIN class_enrollments ce ON ce.enrollment_id = en.id AND ce.person_id = en.person_id
    WHERE en.person_id = v_actor
  ), own AS MATERIALIZED (
    SELECT p.id, p.class_id, p.enrollment_id, p.operation_id, p.state, p.credit_mode, c.title, c.delivery_mode,
      c.starts_at, c.ends_at, o.id AS organization_id, o.name AS organization_name, off.title AS program_title,
      becomuna_auth.school_office_timezone(p.operation_id) AS timezone,
      p.state = 'active' AND p.starts_at <= now() AND (p.ends_at IS NULL OR p.ends_at > now()) AS open,
      row_number() OVER (ORDER BY array_position(ARRAY['active','pending','completed','transferred','withdrawn','cancelled'], p.state),
        CASE WHEN p.state IN ('active','pending') THEN c.starts_at END NULLS LAST, c.starts_at DESC NULLS LAST, p.id) AS place
    FROM placed p JOIN classes c ON c.id = p.class_id JOIN operations op ON op.id = p.operation_id
    JOIN organizations o ON o.id = op.operator_id JOIN deployments d ON d.id = p.deployment_id
    JOIN offering_versions ov ON ov.id = d.offering_version_id JOIN offerings off ON off.id = ov.offering_id
    WHERE p.choice = 1
  ), shown AS MATERIALIZED (
    SELECT * FROM own WHERE place <= 100
  ), hours AS MATERIALIZED (
    SELECT p.class_id, sum(v.minutes) AS minutes
    FROM enrollments en JOIN verified_learning_time v ON v.enrollment_id = en.id AND v.is_current AND v.decision = 'verified'
    LEFT JOIN placed p ON p.id = v.class_enrollment_id
    WHERE en.person_id = v_actor GROUP BY p.class_id
  ), taught AS MATERIALIZED (
    SELECT s.id AS enrollment_id, s.class_id, s.operation_id, s.open, ca.id AS adoption_id, ca.course_version_id
    FROM shown s JOIN class_curriculum_adoptions cca ON cca.class_id = s.class_id
      AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
    JOIN course_adoptions ca ON ca.id = cca.adoption_id
  ), step AS MATERIALIZED (
    -- Lesson activities in the order my_class_curriculum lists them.
    SELECT t.enrollment_id, t.open, t.adoption_id, t.operation_id, a.id AS activity_id, a.title, l.title AS lesson_title, u.title AS unit_title,
      row_number() OVER (PARTITION BY t.enrollment_id ORDER BY u.position, u.id, l.position, l.id, a.position, a.id) AS place,
      EXISTS (SELECT 1 FROM placed p JOIN activity_completions x ON x.class_enrollment_id = p.id
        WHERE p.class_id = t.class_id AND x.activity_id = a.id) AS done
    FROM taught t JOIN course_units u ON u.course_version_id = t.course_version_id
    JOIN lessons l ON l.unit_id = u.id JOIN activities a ON a.lesson_id = l.id
  ), counted AS MATERIALIZED (
    SELECT enrollment_id, count(*) AS total, count(*) FILTER (WHERE done) AS done FROM step GROUP BY enrollment_id
  ), last_step AS MATERIALIZED (
    -- What they opened last, or finished last when that is later or all there is.
    SELECT DISTINCT ON (x.enrollment_id) x.enrollment_id, x.activity_id, x.at, st.title, st.lesson_title, st.unit_title, st.place, st.done
    FROM (
      SELECT p.class_enrollment_id AS enrollment_id, p.activity_id, p.activity_opened_at AS at
      FROM learner_class_positions p JOIN shown s ON s.id = p.class_enrollment_id WHERE p.activity_id IS NOT NULL
      UNION ALL
      SELECT ac.class_enrollment_id, ac.activity_id, ac.completed_at
      FROM activity_completions ac JOIN shown s ON s.id = ac.class_enrollment_id
    ) x JOIN step st ON st.enrollment_id = x.enrollment_id AND st.activity_id = x.activity_id
    ORDER BY x.enrollment_id, x.at DESC, st.place DESC
  ), readable AS MATERIALIZED (
    SELECT t.enrollment_id FROM taught t WHERE t.open AND becomuna_auth.curriculum_adoption_accessible(t.adoption_id, t.operation_id)
  ), next_step AS MATERIALIZED (
    -- The one they were in, else the next unfinished one after it, else the
    -- first unfinished one.
    SELECT DISTINCT ON (st.enrollment_id) st.enrollment_id, st.activity_id, st.title, st.lesson_title, st.unit_title
    FROM step st JOIN readable r ON r.enrollment_id = st.enrollment_id LEFT JOIN last_step ls ON ls.enrollment_id = st.enrollment_id
    WHERE NOT st.done ORDER BY st.enrollment_id, st.place < coalesce(ls.place, 0), st.place
  ), work AS MATERIALIZED (
    SELECT 'assignment' AS kind, w.assignment_id AS id, w.class_enrollment_id, w.title, w.need, w.due_at
    FROM becomuna_auth.learner_assignment_work(v_actor, now() - interval '1 year', now() + interval '1 year') w
    UNION ALL
    SELECT DISTINCT ON (a.id) 'assignment', a.id, ce.id, a.title, 'due', NULL::timestamptz
    FROM placed ce JOIN assignment_recipients ar ON ar.class_enrollment_id = ce.id
    JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id AND rev.published_at <= now()
    JOIN assignments a ON a.id = rev.assignment_id AND a.class_id = ce.class_id AND a.state = 'published'
    WHERE ce.state = 'active' AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now()) AND rev.due_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM assignment_revisions later JOIN assignment_recipients r2 ON r2.assignment_revision_id = later.id
        WHERE later.assignment_id = a.id AND r2.class_enrollment_id = ce.id AND later.published_at <= now() AND later.revision > rev.revision)
      AND NOT EXISTS (SELECT 1 FROM assignment_revisions any_rev JOIN assignment_recipients r3 ON r3.assignment_revision_id = any_rev.id
        JOIN submissions s ON s.recipient_id = r3.id AND s.state IN ('submitted','reviewed','returned')
        WHERE any_rev.assignment_id = a.id AND r3.class_enrollment_id = ce.id)
      AND NOT EXISTS (SELECT 1 FROM gradebook_items i JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = ce.id
        JOIN evaluation_revisions v ON v.evaluation_id = e.id AND v.released_at IS NOT NULL AND v.disposition <> 'missing'
        WHERE i.assignment_id = a.id)
    UNION ALL
    -- Quizzes and tests they can take now, from the read the class page uses.
    SELECT 'assessment', q.administration_id, q.class_enrollment_id, q.title,
      CASE WHEN q.attempt_id IS NULL THEN 'due' ELSE 'started' END, q.closes_at
    FROM shown s CROSS JOIN LATERAL becomuna_auth.my_open_assessments(s.class_id) q WHERE s.open
  ), todo AS MATERIALIZED (
    SELECT w.*, s.class_id, s.title AS class_title, s.organization_name, s.timezone, w.need IN ('missing','past_due') AS overdue,
      row_number() OVER (ORDER BY w.need NOT IN ('missing','past_due'), w.due_at NULLS LAST, w.title, w.id) AS place
    FROM work w JOIN shown s ON s.id = w.class_enrollment_id
  ), last_assignment AS MATERIALIZED (
    SELECT p.class_enrollment_id AS enrollment_id, a.id, a.title, p.assignment_opened_at AS at,
      EXISTS (SELECT 1 FROM work w WHERE w.kind = 'assignment' AND w.id = a.id) AS open
    FROM learner_class_positions p JOIN shown s ON s.id = p.class_enrollment_id
    JOIN assignments a ON a.id = p.assignment_id AND a.state <> 'withdrawn'
  ), meeting AS MATERIALIZED (
    SELECT cs.id, s.class_id, s.title AS class_title, s.organization_name, e.title, e.starts_at, e.ends_at, cs.delivery_mode,
      becomuna_auth.event_time_zone(e.id) AS timezone, row_number() OVER (ORDER BY e.starts_at, cs.id) AS place
    FROM shown s JOIN placed ce ON ce.id = s.id
    JOIN class_sessions cs ON cs.class_id = s.class_id AND cs.state IN ('scheduled','in_progress')
    JOIN calendar_events e ON e.id = cs.event_id AND e.state = 'scheduled'
    WHERE s.state IN ('active','pending') AND e.ends_at > now() AND ce.starts_at <= e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at > e.starts_at)
      AND e.starts_at < now() + interval '1 year'
  ), award AS MATERIALIZED (
    SELECT c.issuance_id, c.title, c.award_kind, c.issuer_name, c.issued_at, c.expires_at,
      row_number() OVER (ORDER BY c.issued_at DESC, c.issuance_id) AS place
    FROM becomuna_auth.my_source_backed_credentials(NULL, 101) c WHERE c.award_kind IS NOT NULL AND c.status = 'current'
  )
  SELECT jsonb_build_object(
    'totals', jsonb_build_object(
      'classes', (SELECT count(*) FROM own),
      'active', (SELECT count(*) FROM own WHERE state = 'active'),
      'completed', (SELECT count(*) FROM own WHERE state = 'completed'),
      'overdue', (SELECT count(*) FROM todo WHERE overdue),
      'work', (SELECT count(*) FROM todo),
      'sessions', (SELECT count(*) FROM meeting),
      'awards', (SELECT count(*) FROM award),
      'confirmedMinutes', (SELECT coalesce(sum(minutes), 0)::text FROM hours)),
    'classes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'classId', s.class_id, 'classEnrollmentId', s.id, 'enrollmentId', s.enrollment_id, 'title', s.title,
        'organizationId', s.organization_id, 'organizationName', s.organization_name, 'programTitle', s.program_title,
        'state', s.state, 'creditMode', s.credit_mode, 'deliveryMode', s.delivery_mode,
        'startsAt', s.starts_at, 'endsAt', s.ends_at, 'timezone', s.timezone,
        'activityCount', coalesce(n.total, 0), 'completedActivityCount', coalesce(n.done, 0),
        'confirmedMinutes', coalesce((SELECT h.minutes FROM hours h WHERE h.class_id = s.class_id), 0)::text,
        'nextActivity', CASE WHEN ns.enrollment_id IS NOT NULL THEN jsonb_build_object(
          'activityId', ns.activity_id, 'title', ns.title, 'lessonTitle', ns.lesson_title, 'unitTitle', ns.unit_title) END,
        'lastActivity', CASE WHEN ls.enrollment_id IS NOT NULL THEN jsonb_build_object(
          'activityId', ls.activity_id, 'title', ls.title, 'lessonTitle', ls.lesson_title, 'unitTitle', ls.unit_title, 'at', ls.at) END,
        'lastAssignment', CASE WHEN la.enrollment_id IS NOT NULL THEN jsonb_build_object(
          'assignmentId', la.id, 'title', la.title, 'at', la.at, 'open', la.open) END,
        'nextSession', (SELECT jsonb_build_object('startsAt', m.starts_at, 'endsAt', m.ends_at, 'timezone', m.timezone)
          FROM meeting m WHERE m.class_id = s.class_id ORDER BY m.place LIMIT 1)
      ) ORDER BY s.place), '[]')
      FROM shown s LEFT JOIN counted n ON n.enrollment_id = s.id LEFT JOIN next_step ns ON ns.enrollment_id = s.id
      LEFT JOIN last_step ls ON ls.enrollment_id = s.id LEFT JOIN last_assignment la ON la.enrollment_id = s.id),
    'work', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', t.kind, 'id', t.id, 'classId', t.class_id, 'title', t.title,
        'classTitle', t.class_title, 'organizationName', t.organization_name, 'need', t.need, 'overdue', t.overdue,
        'dueAt', t.due_at, 'timezone', t.timezone) ORDER BY t.place), '[]') FROM todo t WHERE t.place <= 20),
    'sessions', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'classId', m.class_id, 'title', m.title,
        'classTitle', m.class_title, 'organizationName', m.organization_name, 'deliveryMode', m.delivery_mode,
        'startsAt', m.starts_at, 'endsAt', m.ends_at, 'timezone', m.timezone) ORDER BY m.place), '[]') FROM meeting m WHERE m.place <= 10),
    'awards', (SELECT coalesce(jsonb_agg(jsonb_build_object('issuanceId', a.issuance_id, 'title', a.title, 'kind', a.award_kind,
        'issuerName', a.issuer_name, 'issuedAt', a.issued_at, 'expiresAt', a.expires_at) ORDER BY a.place), '[]') FROM award a WHERE a.place <= 6)
  ) INTO v_result;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.my_learning_summary(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_learning_summary(uuid,text) TO becomuna_app;

-- As before, and true for someone who left: their history is still theirs.
CREATE OR REPLACE FUNCTION becomuna_auth.actor_participation(OUT family boolean, OUT learner boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM guardian_authorities a
     WHERE a.guardian_id = becomuna_auth.actor() AND a.revoked_at IS NULL
       AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
  ) OR EXISTS (
    SELECT 1 FROM account_signups s
     WHERE s.person_id = becomuna_auth.actor() AND s.consumed_at IS NOT NULL
       AND s.purpose = 'family'
  ), EXISTS (
    SELECT 1 FROM enrollments e
     WHERE e.person_id = becomuna_auth.actor() AND e.state IN ('pending', 'active', 'completed', 'withdrawn', 'transferred')
  )
$$;
