-- 0313-next-things: the right next thing for a learner, and one list of work.
--
-- 1. My Learning counts everything: work, sessions and awards were counted from
--    the first 100 classes and the first 101 awards. A quiz waits for a learner
--    until they hand it in once; one that may be taken again stays on the class
--    page. A quiz they started is remembered from their own attempt.
-- 2. The work list gets the kinds it did not know. Each is derived from the
--    record it is about, by the rule of the command that finishes it, so it is
--    gone when that is done. Kinds about health, support, custody, reported
--    messages, age and inquiries say only how many wait, and name nobody.
--
-- 3. A result that a reviewer returned can be made final again, and an accepted
--    one can be put in the gradebook later, once, however often that is asked.
--    One read says what each result needs next, for the pages and for the list.
--
-- To add a kind: a function that returns these same columns (or a query in the
-- one of these its people already have), one line in my_work_items when the
-- function is new, the kind in the API's list and its words in the web's.
--
-- Adds functions, and replaces three with the same signature. No table, no index
-- and no stored row changes.

CREATE FUNCTION becomuna_auth.my_waiting_assessments(p_class uuid)
RETURNS TABLE(administration_id uuid, title text, class_enrollment_id uuid, attempt_id uuid, closes_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT q.administration_id, q.title, q.class_enrollment_id, q.attempt_id, q.closes_at
  FROM becomuna_auth.my_open_assessments(p_class) q
  WHERE q.attempt_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM assessment_attempts a
    WHERE a.administration_id = q.administration_id AND a.class_enrollment_id = q.class_enrollment_id
      AND a.access_grant_id IS NOT DISTINCT FROM q.access_grant_id AND a.state IN ('submitted', 'evaluated'))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_waiting_assessments(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.my_learning_summary(p_session uuid, p_digest text)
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
    -- Quizzes and tests that still wait for them, in every class they are in.
    SELECT 'assessment', q.administration_id, q.class_enrollment_id, q.title,
      CASE WHEN q.attempt_id IS NULL THEN 'due' ELSE 'started' END, q.closes_at
    FROM own s CROSS JOIN LATERAL becomuna_auth.my_waiting_assessments(s.class_id) q WHERE s.open
  ), todo AS MATERIALIZED (
    SELECT w.*, s.class_id, s.title AS class_title, s.organization_name, s.timezone, w.need IN ('missing','past_due') AS overdue,
      row_number() OVER (ORDER BY w.need NOT IN ('missing','past_due'), w.due_at NULLS LAST, w.title, w.id) AS place
    FROM work w JOIN own s ON s.id = w.class_enrollment_id
  ), last_assignment AS MATERIALIZED (
    SELECT p.class_enrollment_id AS enrollment_id, a.id, a.title, p.assignment_opened_at AS at,
      EXISTS (SELECT 1 FROM work w WHERE w.kind = 'assignment' AND w.id = a.id) AS open
    FROM learner_class_positions p JOIN shown s ON s.id = p.class_enrollment_id
    JOIN assignments a ON a.id = p.assignment_id AND a.state <> 'withdrawn'
  ), last_assessment AS MATERIALIZED (
    -- A quiz they started and have not handed in, from their own attempt: when
    -- they last saved an answer, or when they started.
    SELECT DISTINCT ON (a.class_enrollment_id) a.class_enrollment_id AS enrollment_id, w.id, w.title,
      greatest(a.started_at, (SELECT max(r.recorded_at) FROM assessment_responses r WHERE r.attempt_id = a.id)) AS at
    FROM work w JOIN assessment_attempts a ON a.administration_id = w.id AND a.class_enrollment_id = w.class_enrollment_id AND a.state = 'started'
    WHERE w.kind = 'assessment' AND w.need = 'started' ORDER BY a.class_enrollment_id, 4 DESC, w.id
  ), meeting AS MATERIALIZED (
    SELECT cs.id, s.class_id, s.title AS class_title, s.organization_name, e.title, e.starts_at, e.ends_at, cs.delivery_mode,
      becomuna_auth.event_time_zone(e.id) AS timezone, row_number() OVER (ORDER BY e.starts_at, cs.id) AS place
    FROM own s JOIN placed ce ON ce.id = s.id
    JOIN class_sessions cs ON cs.class_id = s.class_id AND cs.state IN ('scheduled','in_progress')
    JOIN calendar_events e ON e.id = cs.event_id AND e.state = 'scheduled'
    WHERE s.state IN ('active','pending') AND e.ends_at > now() AND ce.starts_at <= e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at > e.starts_at)
      AND e.starts_at < now() + interval '1 year'
  ), award AS MATERIALIZED (
    SELECT c.issuance_id, c.title, c.award_kind, c.issuer_name, c.issued_at, c.expires_at,
      row_number() OVER (ORDER BY c.issued_at DESC, c.issuance_id) AS place
    FROM credential_issuances i CROSS JOIN LATERAL becomuna_auth.my_source_backed_credentials(NULL, 1, NULL, i.id) c
    WHERE i.person_id = v_actor AND c.award_kind IS NOT NULL AND c.status = 'current'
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
        'lastAssessment', CASE WHEN lq.enrollment_id IS NOT NULL THEN jsonb_build_object(
          'administrationId', lq.id, 'title', lq.title, 'at', lq.at) END,
        'nextSession', (SELECT jsonb_build_object('startsAt', m.starts_at, 'endsAt', m.ends_at, 'timezone', m.timezone)
          FROM meeting m WHERE m.class_id = s.class_id ORDER BY m.place LIMIT 1)
      ) ORDER BY s.place), '[]')
      FROM shown s LEFT JOIN counted n ON n.enrollment_id = s.id LEFT JOIN next_step ns ON ns.enrollment_id = s.id
      LEFT JOIN last_step ls ON ls.enrollment_id = s.id LEFT JOIN last_assignment la ON la.enrollment_id = s.id
      LEFT JOIN last_assessment lq ON lq.enrollment_id = s.id),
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

-- The operations of the selected workspace, or of the one operation asked for.
-- Without a workspace: that operation, or for the person's own work all of them.
CREATE FUNCTION becomuna_auth.work_operations(p_operation uuid, p_own boolean)
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH chosen AS (SELECT nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid AS organization,
    coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true' AS wide,
    string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids',true),''),',') AS ids)
  SELECT coalesce(array_agg(o.id),'{}') FROM operations o CROSS JOIN chosen c
  WHERE becomuna_auth.actor() IS NOT NULL AND o.status='active' AND (p_operation IS NULL OR o.id=p_operation)
    AND CASE WHEN c.organization IS NULL THEN p_own OR p_operation IS NOT NULL
      ELSE o.operator_id=c.organization AND (c.wide OR o.id::text=ANY(c.ids)) END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.work_operations(uuid,boolean) FROM PUBLIC;

-- What waits for a person as a learner or for their child: quizzes to take and
-- a seat that is held for a few days.
CREATE FUNCTION becomuna_auth.personal_next_rows(p_operation uuid)
RETURNS TABLE(item_key text,kind text,role text,record_id uuid,title text,context text,person_id uuid,state text,amount integer,total integer,
  due_at timestamptz,due_on date,since timestamptz,operation_id uuid,class_id uuid,deployment_id uuid,site_id uuid,launch_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.actor(); v_operations uuid[] := becomuna_auth.work_operations(p_operation,true);
BEGIN
  RETURN QUERY
  WITH placed AS MATERIALIZED (
    SELECT DISTINCT ce.class_id,ce.operation_id FROM class_enrollments ce
    WHERE ce.person_id=v_actor AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND ce.operation_id=ANY(v_operations)
  )
  SELECT DISTINCT ON (q.administration_id) 'assessments:'||q.administration_id,'assessments','learner',q.administration_id,q.title,c.title,NULL::uuid,
    CASE WHEN q.attempt_id IS NOT NULL THEN 'started' END,NULL::integer,NULL::integer,
    q.closes_at,NULL::date,NULL::timestamptz,p.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM placed p JOIN classes c ON c.id=p.class_id CROSS JOIN LATERAL becomuna_auth.my_waiting_assessments(p.class_id) q;

  RETURN QUERY
  WITH held AS MATERIALIZED (
    SELECT r.id,r.expires_at,r.created_at,e.person_id,c.id AS class_id,c.title,d.id AS deployment_id,d.name,d.operation_id
    FROM seat_reservations r JOIN waitlist_entries e ON e.id=r.waitlist_id
    JOIN registration_windows w ON w.id=e.window_id JOIN classes c ON c.id=w.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE r.state='held' AND r.expires_at>now() AND d.operation_id=ANY(v_operations)
      AND (e.person_id=v_actor OR EXISTS (SELECT 1 FROM guardian_authorities g WHERE g.guardian_id=v_actor AND g.dependent_id=e.person_id))
  )
  SELECT 'seat-offers:'||h.id,'seat-offers',CASE WHEN h.person_id=v_actor THEN 'learner' ELSE 'guardian' END,h.id,h.title,h.name,h.person_id,
    NULL::text,NULL::integer,NULL::integer,h.expires_at,NULL::date,h.created_at,h.operation_id,h.class_id,h.deployment_id,NULL::uuid,NULL::uuid
  FROM held h WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(h.person_id);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_next_rows(uuid) FROM PUBLIC;

-- The newest result of each scored attempt in some classes, and what it needs
-- next: a review, a correction after it was returned, a place in the gradebook,
-- or a release. The work list and the pages that finish it all read this.
CREATE FUNCTION becomuna_auth.assessment_result_steps(p_classes uuid[])
RETURNS TABLE(attempt_id uuid,administration_id uuid,class_id uuid,class_enrollment_id uuid,person_id uuid,title text,purpose text,
  result_id uuid,revision integer,points numeric,max_points numeric,finalized_at timestamptz,review_id uuid,decision text,reason text,decided_at timestamptz,
  grade_revision_id uuid,grade_revision integer,step text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id,ad.id,a.class_id,ce.id,ce.person_id,s.title,ad.purpose,r.id,r.revision,r.points,r.max_points,r.finalized_at,
    w.id,w.decision,w.reason,w.decided_at,head.id,coalesce(head.revision,0),
    CASE WHEN w.decision='returned' THEN 'returned' WHEN w.decision='rejected' THEN 'rejected'
      WHEN w.id IS NULL AND (ad.purpose='assessed' OR ad.requires_result_review) THEN 'review'
      WHEN ad.purpose<>'assessed' THEN 'done'
      WHEN NOT EXISTS (SELECT 1 FROM evaluation_revisions x WHERE x.assessment_result_id=r.id) THEN 'add'
      WHEN head.assessment_result_id=r.id AND head.state='finalized' AND head.released_at IS NULL THEN 'release'
      ELSE 'done' END
  FROM assessment_attempts a JOIN assessment_administrations ad ON ad.id=a.administration_id
  JOIN assessment_versions v ON v.id=ad.assessment_version_id JOIN assessments s ON s.id=v.assessment_id
  JOIN class_enrollments ce ON ce.id=a.class_enrollment_id
  CROSS JOIN LATERAL (SELECT x.* FROM assessment_results x WHERE x.attempt_id=a.id ORDER BY x.revision DESC LIMIT 1) r
  LEFT JOIN LATERAL (SELECT x.* FROM assessment_result_reviews x WHERE x.result_id=r.id ORDER BY x.decided_at DESC,x.id DESC LIMIT 1) w ON true
  LEFT JOIN LATERAL (SELECT x.* FROM gradebook_items g JOIN evaluations e ON e.item_id=g.id AND e.class_enrollment_id=ce.id
    JOIN evaluation_revisions x ON x.evaluation_id=e.id WHERE g.administration_id=ad.id ORDER BY g.created_at,g.id,x.revision DESC LIMIT 1) head ON true
  WHERE a.class_id=ANY(p_classes) AND a.state='evaluated'
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_result_steps(uuid[]) FROM PUBLIC;

-- The results of one class for the people who may review and record them. They
-- already choose a result to review by its learner and title. Its points, the
-- reason of a decision and results with nothing left to do are only for those
-- who may read that learner's grades or who score that assessment.
CREATE FUNCTION becomuna_auth.class_assessment_results(p_class uuid,p_limit integer,p_after uuid)
RETURNS TABLE(attempt_id uuid,administration_id uuid,class_enrollment_id uuid,given_name text,family_name text,title text,purpose text,
  result_id uuid,revision integer,points numeric,max_points numeric,finalized_at timestamptz,review_id uuid,reason text,
  grade_revision_id uuid,grade_revision integer,step text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (SELECT 1 WHERE becomuna_auth.actor_teaches_class(p_class)),
  scores AS MATERIALIZED (
    SELECT DISTINCT sa.administration_id FROM assessment_scoring_assignments sa
    JOIN role_assignments ra ON ra.id=sa.role_assignment_id AND ra.person_id=sa.scorer_id
    JOIN assessment_administrations ad ON ad.id=sa.administration_id JOIN classes c ON c.id=ad.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE ad.class_id=p_class AND sa.scorer_id=becomuna_auth.actor()
      AND sa.revoked_at IS NULL AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
      AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
  )
  SELECT s.attempt_id,s.administration_id,s.class_enrollment_id,p.given_name,p.family_name,s.title,s.purpose,
    s.result_id,s.revision,CASE WHEN sees.points THEN s.points END,s.max_points,s.finalized_at,s.review_id,
    CASE WHEN sees.points THEN s.reason END,s.grade_revision_id,s.grade_revision,s.step
  FROM allowed CROSS JOIN LATERAL becomuna_auth.assessment_result_steps(ARRAY[p_class]) s JOIN persons p ON p.id=s.person_id
  CROSS JOIN LATERAL (SELECT s.administration_id IN (SELECT x.administration_id FROM scores x)
    OR coalesce(becomuna_auth.can_read_evaluation(s.class_enrollment_id,NULL),false) AS points) sees
  WHERE s.person_id<>becomuna_auth.actor() AND (p_after IS NULL OR s.attempt_id>p_after)
    AND (sees.points OR s.step NOT IN ('rejected','done'))
  ORDER BY s.attempt_id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_assessment_results(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_assessment_results(uuid,integer,uuid) TO becomuna_app;

-- The newest result of the attempts someone was asked to score, by the rule of
-- finalize_assessment_result, so they make it final again from what they read.
CREATE FUNCTION becomuna_auth.scored_attempt_results(p_scoring_assignment uuid,p_attempts uuid[])
RETURNS TABLE(attempt_id uuid,revision integer,points numeric,max_points numeric,step text,reason text,scores_changed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH mine AS MATERIALIZED (
    SELECT sa.administration_id,ad.class_id FROM assessment_scoring_assignments sa
    JOIN role_assignments ra ON ra.id=sa.role_assignment_id AND ra.person_id=sa.scorer_id
    JOIN assessment_administrations ad ON ad.id=sa.administration_id JOIN classes c ON c.id=ad.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE sa.id=p_scoring_assignment AND sa.scorer_id=becomuna_auth.actor()
      AND sa.revoked_at IS NULL AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
      AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
  )
  SELECT s.attempt_id,s.revision,s.points,s.max_points,s.step,CASE WHEN s.step='returned' THEN s.reason END,
    EXISTS (SELECT 1 FROM assessment_item_scores x WHERE x.attempt_id=s.attempt_id AND x.scored_at>s.finalized_at)
  FROM mine m CROSS JOIN LATERAL becomuna_auth.assessment_result_steps(ARRAY[m.class_id]) s
  WHERE s.administration_id=m.administration_id AND s.attempt_id=ANY(p_attempts)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.scored_attempt_results(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.scored_attempt_results(uuid,uuid[]) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_assessment_result(
 p_session uuid,p_digest text,p_result uuid,p_review uuid,p_gradebook_item uuid,
 p_evaluation uuid,p_revision uuid,p_expected_head integer,p_feedback text
)
RETURNS TABLE(evaluation_id uuid,revision_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; result assessment_results%ROWTYPE; a assessment_attempts%ROWTYPE;
        ad assessment_administrations%ROWTYPE; review assessment_result_reviews%ROWTYPE;
        ce class_enrollments%ROWTYPE; item gradebook_items%ROWTYPE; eval evaluations%ROWTYPE;
        prior evaluation_revisions%ROWTYPE; head integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO result FROM assessment_results WHERE id=p_result;
 SELECT * INTO a FROM assessment_attempts WHERE id=result.attempt_id;
 SELECT * INTO ad FROM assessment_administrations WHERE id=a.administration_id;
 SELECT * INTO review FROM assessment_result_reviews WHERE id=p_review;
 SELECT * INTO ce FROM class_enrollments WHERE id=a.class_enrollment_id;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 -- One at a time for an attempt, so the same result is never added twice.
 PERFORM 1 FROM assessment_attempts WHERE id=a.id FOR UPDATE;
 IF ad.purpose<>'assessed' OR review.id IS NULL OR review.result_id<>result.id
   OR review.decision<>'accepted' OR (ad.requires_result_review AND review.decision<>'accepted')
 THEN RAISE EXCEPTION 'assessment result is not adopted' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO item FROM gradebook_items WHERE id=p_gradebook_item;
 IF item.id IS NULL THEN
  INSERT INTO gradebook_items(
   id,class_id,administration_id,administration_purpose,administration_key,title,category,max_points
  ) VALUES(
   p_gradebook_item,a.class_id,ad.id,'assessed',ad.id::text,
   (SELECT av.configuration->>'title' FROM assessment_versions av
    WHERE av.id=ad.assessment_version_id),'assessment',result.max_points
  );
  SELECT * INTO item FROM gradebook_items WHERE id=p_gradebook_item;
 ELSIF item.class_id IS DISTINCT FROM a.class_id OR item.administration_id IS DISTINCT FROM ad.id THEN
  RAISE EXCEPTION 'assessment gradebook item conflict' USING ERRCODE='unique_violation';
 END IF;
 SELECT * INTO eval FROM evaluations WHERE id=p_evaluation;
 IF eval.id IS NULL THEN
  INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  VALUES(p_evaluation,item.id,ad.id::text,ce.id,ce.class_id);
  SELECT * INTO eval FROM evaluations WHERE id=p_evaluation;
 ELSIF eval.item_id<>item.id OR eval.class_enrollment_id<>ce.id THEN
  RAISE EXCEPTION 'assessment evaluation conflict' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM evaluation_revisions v WHERE v.id=p_revision
   AND v.evaluation_id=eval.id AND v.assessment_result_id=result.id AND v.review_id=review.id)
 THEN RETURN QUERY SELECT eval.id,p_revision,
  (SELECT v.revision FROM evaluation_revisions v WHERE v.id=p_revision); RETURN; END IF;
 SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=eval.id
 ORDER BY revision DESC LIMIT 1;
 -- Already there, from another visit or another person.
 IF prior.assessment_result_id=result.id THEN
  RETURN QUERY SELECT eval.id,prior.id,prior.revision; RETURN;
 END IF;
 -- A newer result, or a later decision to return this one, comes first.
 IF EXISTS(SELECT 1 FROM assessment_results n WHERE n.attempt_id=a.id AND n.revision>result.revision)
  OR (SELECT w.decision FROM assessment_result_reviews w WHERE w.result_id=result.id
   ORDER BY w.decided_at DESC,w.id DESC LIMIT 1)<>'accepted' THEN
  RAISE EXCEPTION 'assessment result revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 head:=COALESCE(prior.revision,0);
 IF head<>p_expected_head THEN
  RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 INSERT INTO evaluation_revisions(
  id,evaluation_id,class_enrollment_id,class_id,administration_key,administration_id,
  revision,assessment_result_id,assessment_attempt_id,assessment_purpose,review_id,
  review_decision,points,state,evaluator_id,recorded_at,disposition,feedback
 ) VALUES(
  p_revision,eval.id,ce.id,ce.class_id,ad.id::text,ad.id,head+1,result.id,a.id,'assessed',
  review.id,'accepted',result.points,'finalized',actor_id,clock_timestamp(),'scored',p_feedback
 );
 RETURN QUERY SELECT eval.id,p_revision,head+1;
END $$;

-- What waits for the people who teach and score a class, one row for each
-- assessment or class.
CREATE FUNCTION becomuna_auth.teaching_review_rows(p_operation uuid, p_today date, p_day_start timestamptz)
RETURNS TABLE(item_key text,kind text,role text,record_id uuid,title text,context text,person_id uuid,state text,amount integer,total integer,
  due_at timestamptz,due_on date,since timestamptz,operation_id uuid,class_id uuid,deployment_id uuid,site_id uuid,launch_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.actor(); v_operations uuid[] := becomuna_auth.work_operations(p_operation,false);
BEGIN
  IF cardinality(v_operations)=0 THEN RETURN; END IF;
  -- Handed-in quizzes and tests this person was asked to score.
  RETURN QUERY
  WITH mine AS MATERIALIZED (
    SELECT DISTINCT ON (sa.administration_id) sa.id,sa.administration_id,c.id AS class_id,c.title AS class_title,d.operation_id
    FROM assessment_scoring_assignments sa JOIN role_assignments ra ON ra.id=sa.role_assignment_id AND ra.person_id=sa.scorer_id
    JOIN assessment_administrations ad ON ad.id=sa.administration_id
    JOIN classes c ON c.id=ad.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE sa.scorer_id=v_actor AND sa.revoked_at IS NULL AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
      AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND d.operation_id=ANY(v_operations) AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
    ORDER BY sa.administration_id,sa.valid_from DESC,sa.id
  )
  SELECT 'scoring:'||m.administration_id||coalesce(':'||q.need,''),'scoring','teacher',m.id,q.title,m.class_title,NULL::uuid,q.need,count(*)::integer,NULL::integer,
    NULL::timestamptz,NULL::date,min(q.since),m.operation_id,m.class_id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM mine m JOIN (
    SELECT a.administration_id,s.title,NULL::text AS need,a.submitted_at AS since FROM assessment_attempts a
    JOIN assessment_administrations ad ON ad.id=a.administration_id JOIN assessment_versions v ON v.id=ad.assessment_version_id
    JOIN assessments s ON s.id=v.assessment_id WHERE a.state='submitted' AND a.administration_id IN (SELECT x.administration_id FROM mine x)
    UNION ALL
    -- Returned by the reviewer: to correct and make final again.
    SELECT r.administration_id,r.title,'returned',r.decided_at
    FROM becomuna_auth.assessment_result_steps((SELECT array_agg(DISTINCT x.class_id) FROM mine x)) r WHERE r.step='returned'
  ) q ON q.administration_id=m.administration_id
  GROUP BY m.id,m.administration_id,q.title,q.need,m.class_title,m.operation_id,m.class_id;

  -- Scored results to review, to put in the gradebook, and there to release. A
  -- practice result needs a review only when its assessment asks for one.
  RETURN QUERY
  WITH mine AS MATERIALIZED (
    SELECT c.id,c.title,d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
    WHERE d.operation_id=ANY(v_operations)
      AND EXISTS (SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor)
      AND becomuna_auth.actor_teaches_class(c.id)
  )
  SELECT 'results:'||r.step||':'||r.administration_id,'results','teacher',r.administration_id,r.title,m.title,NULL::uuid,r.step,count(*)::integer,NULL::integer,
    NULL::timestamptz,NULL::date,min(coalesce(r.decided_at,r.finalized_at)),m.operation_id,m.id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM becomuna_auth.assessment_result_steps((SELECT array_agg(x.id) FROM mine x)) r JOIN mine m ON m.id=r.class_id
  WHERE r.step IN ('review','add','release') AND r.person_id<>v_actor
  GROUP BY r.step,r.administration_id,r.title,m.title,m.operation_id,m.id;

  -- Study groups learners asked for, by the rule of the decision.
  RETURN QUERY
  WITH asked AS MATERIALIZED (
    SELECT q.class_id,count(*)::integer AS waiting,min(q.created_at) AS since FROM study_group_creation_requests q
    WHERE q.state='requested' AND EXISTS (SELECT 1 FROM class_staff_assignments a WHERE a.class_id=q.class_id AND a.person_id=v_actor
      AND a.role IN ('teacher','instructor','facilitator') AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))
    GROUP BY q.class_id
  )
  SELECT 'study-group-requests:'||c.id,'study-group-requests','teacher',c.id,c.title,NULL::text,NULL::uuid,NULL::text,q.waiting,NULL::integer,
    NULL::timestamptz,NULL::date,q.since,d.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM asked q JOIN classes c ON c.id=q.class_id JOIN deployments d ON d.id=c.deployment_id
  WHERE d.operation_id=ANY(v_operations) AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery');

  -- Learners a teacher wanted to look at again by now: how many, never why.
  RETURN QUERY
  WITH due AS MATERIALIZED (
    SELECT ce.class_id,ce.operation_id,count(DISTINCT ce.id)::integer AS waiting,min(f.check_on) AS check_on
    FROM class_follow_ups f JOIN class_enrollments ce ON ce.id=f.class_enrollment_id
    WHERE f.check_on<=p_today AND f.closed_at IS NULL AND ce.operation_id=ANY(v_operations)
      AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND EXISTS (SELECT 1 FROM class_staff_assignments a WHERE a.class_id=ce.class_id AND a.person_id=v_actor)
    GROUP BY ce.class_id,ce.operation_id
  )
  SELECT 'class-check-ins:'||c.id,'class-check-ins','teacher',c.id,c.title,NULL::text,NULL::uuid,NULL::text,q.waiting,NULL::integer,
    p_day_start+(q.check_on-p_today)*interval '24 hours'+interval '12 hours',q.check_on,NULL::timestamptz,q.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM due q JOIN classes c ON c.id=q.class_id WHERE becomuna_auth.actor_teaches_class(c.id);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.teaching_review_rows(uuid,date,timestamptz) FROM PUBLIC;

-- What waits in the Enrollment queues of one operation, for the people the
-- work list already gives that operation's applications to.
CREATE FUNCTION becomuna_auth.enrollment_review_rows(p_operation uuid, p_site_only boolean, p_today date, p_day_start timestamptz)
RETURNS TABLE(item_key text,kind text,role text,record_id uuid,title text,context text,person_id uuid,state text,amount integer,total integer,
  due_at timestamptz,due_on date,since timestamptz,operation_id uuid,class_id uuid,deployment_id uuid,site_id uuid,launch_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor(); v_operations uuid[] := becomuna_auth.work_operations(p_operation,false);
  v_organization uuid; v_name text; v_roles text[]; v_permissions text[];
BEGIN
  IF p_operation IS NULL OR p_site_only IS DISTINCT FROM false OR NOT p_operation=ANY(v_operations) THEN RETURN; END IF;
  SELECT o.operator_id,o.name INTO v_organization,v_name FROM operations o WHERE o.id=p_operation;
  SELECT coalesce(array_agg(DISTINCT w.role_code),'{}'),coalesce(array_agg(DISTINCT w.permission_code),'{}') INTO v_roles,v_permissions
  FROM becomuna_auth.actor_workspaces() w WHERE w.organization_id=v_organization AND (w.operation_id IS NULL OR w.operation_id=p_operation);
  -- The registrar's work, by the rule staff_work_rows uses.
  IF NOT (EXISTS (SELECT 1 FROM unnest(v_roles) r(code) WHERE r.code ~* 'registrar')
    OR (NOT 'manage_organization'=ANY(v_permissions) AND v_permissions && ARRAY['write_academic_record','issue_academic_record','write_enrollment'])) THEN RETURN; END IF;

  IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'write_enrollment') THEN
    -- Earlier learning to decide, for someone who is still in the program. The
    -- item opens their program record, so it carries that enrollment.
    RETURN QUERY
    SELECT 'earlier-learning:'||g.id,'earlier-learning','registrar',e.id,coalesce(nullif(btrim(r.rule->>'title'),''),cv.title,'Program requirement'),d.name,g.person_id,
      NULL::text,NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,g.created_at,p_operation,NULL::uuid,d.id,NULL::uuid,NULL::uuid
    FROM requirement_recognitions g JOIN learning_requirements r ON r.id=g.requirement_id LEFT JOIN course_versions cv ON cv.id=r.required_course_version_id
    JOIN LATERAL (SELECT en.id,en.deployment_id FROM enrollments en JOIN deployments dep ON dep.id=en.deployment_id AND dep.operation_id=p_operation
        AND dep.offering_version_id=r.offering_version_id
      WHERE en.person_id=g.person_id AND en.state IN ('pending','active') ORDER BY (en.id=g.enrollment_id) DESC,en.starts_at DESC,en.id LIMIT 1) e ON true
    JOIN deployments d ON d.id=e.deployment_id
    WHERE g.operation_id=p_operation AND g.state='requested' AND NOT becomuna_auth.actor_is_self_or_enrollment_guardian(g.person_id);

    -- Classes with a free seat, open registration and someone who may have it.
    RETURN QUERY
    WITH class AS MATERIALIZED (
      SELECT c.id,c.title,c.capacity,d.id AS deployment_id,d.name FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=p_operation AND c.state='active' AND (c.ends_at IS NULL OR c.ends_at>now())
        AND EXISTS (SELECT 1 FROM registration_windows w JOIN waitlist_entries e ON e.window_id=w.id AND e.state='waiting' WHERE w.class_id=c.id)
    ), free AS MATERIALIZED (
      SELECT c.*,CASE WHEN c.capacity IS NOT NULL THEN c.capacity-held_seats(c.id,now())
        -(SELECT count(*)::integer FROM class_enrollments ce WHERE ce.class_id=c.id AND ce.state IN ('pending','active')) END AS seats FROM class c
    ), line AS MATERIALIZED (
      SELECT f.id AS class_id,e.person_id,e.queued_at FROM free f JOIN registration_windows w ON w.class_id=f.id AND w.state='open'
        AND w.opens_at<=now() AND (w.closes_at IS NULL OR w.closes_at>now())
      JOIN waitlist_entries e ON e.window_id=w.id AND e.state='waiting'
      WHERE (f.seats IS NULL OR f.seats>0)
        AND NOT EXISTS (SELECT 1 FROM seat_reservations r WHERE r.waitlist_id=e.id AND r.state='held' AND r.expires_at>now())
    )
    SELECT 'seats-to-offer:'||f.id,'seats-to-offer','registrar',f.id,f.title,f.name,NULL::uuid,NULL::text,f.seats,q.waiting,
      NULL::timestamptz,NULL::date,q.since,p_operation,f.id,f.deployment_id,NULL::uuid,NULL::uuid
    FROM free f JOIN (SELECT l.class_id,count(*)::integer AS waiting,min(l.queued_at) AS since FROM line l
      WHERE NOT becomuna_auth.class_waits_for_earlier(l.person_id,l.class_id) GROUP BY l.class_id) q ON q.class_id=f.id;

    -- People who put off their start and are back within two weeks, or late.
    RETURN QUERY
    SELECT 'deferrals:'||f.id,'deferrals','registrar',f.id,d.name,NULL::text,f.person_id,NULL::text,NULL::integer,NULL::integer,
      p_day_start+(f.return_on-p_today)*interval '24 hours'+interval '12 hours',f.return_on,f.created_at,p_operation,NULL::uuid,d.id,NULL::uuid,NULL::uuid
    FROM becomuna_auth.open_enrollment_deferrals() f JOIN deployments d ON d.id=f.deployment_id AND d.operation_id=p_operation
    WHERE f.return_on<=p_today+14;
  END IF;

  IF becomuna_auth.may_follow_prospects(p_operation) THEN
    -- People who asked something: to look at again by now, else new. Only how
    -- many, because what they wrote stays in the queue.
    RETURN QUERY
    WITH person AS MATERIALIZED (
      SELECT p.id,p.status,f.next_on,asked.at,asked.question FROM prospects p
      LEFT JOIN LATERAL (SELECT x.next_on FROM prospect_follow_ups x WHERE x.prospect_id=p.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1) f ON true
      CROSS JOIN LATERAL (SELECT max(a.asked_at) AS at,bool_or(a.kind IN ('question','website')) AS question FROM becomuna_auth.prospect_asked(p.id) a) asked
      WHERE p.owner_id=v_organization AND asked.at IS NOT NULL AND (p.status='new' OR (p.status<>'closed' AND f.next_on<=p_today))
    ), judged AS (
      SELECT p.*,CASE WHEN p.next_on<=p_today THEN 'due'
        WHEN p.question OR NOT (SELECT g.applied OR g.enrolled FROM becomuna_auth.prospect_progress(p.id,NULL) g) THEN 'new' END AS need FROM person p
    )
    SELECT 'inquiries:'||j.need||':'||p_operation,'inquiries','registrar',p_operation,v_name,NULL::text,NULL::uuid,j.need,count(*)::integer,NULL::integer,
      CASE WHEN j.need='due' THEN p_day_start+(min(j.next_on)-p_today)*interval '24 hours'+interval '12 hours' END,
      CASE WHEN j.need='due' THEN min(j.next_on) END,min(j.at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM judged j WHERE j.need IS NOT NULL GROUP BY j.need;
  END IF;

  IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'write_attendance') AND becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance')
    AND EXISTS (SELECT 1 FROM attendance_letter_levels l WHERE l.operation_id=p_operation AND l.retired_at IS NULL) THEN
    RETURN QUERY
    SELECT 'attendance-letters:'||p_operation,'attendance-letters','registrar',p_operation,v_name,NULL::text,NULL::uuid,NULL::text,q.n,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM (SELECT count(*)::integer AS n FROM becomuna_auth.attendance_letters_due_rows(p_operation)) q WHERE q.n>0;
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enrollment_review_rows(uuid,boolean,date,timestamptz) FROM PUBLIC;

-- What waits for the people who lead, care for or pay for an organization.
CREATE FUNCTION becomuna_auth.office_review_rows(p_session uuid, p_digest text, p_operation uuid, p_today date, p_day_start timestamptz)
RETURNS TABLE(item_key text,kind text,role text,record_id uuid,title text,context text,person_id uuid,state text,amount integer,total integer,
  due_at timestamptz,due_on date,since timestamptz,operation_id uuid,class_id uuid,deployment_id uuid,site_id uuid,launch_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor(); v_operations uuid[] := becomuna_auth.work_operations(p_operation,false);
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid; v_name text;
  v_selected boolean := nullif(current_setting('becomuna.workspace_organization_id',true),'') IS NOT NULL;
  v_wide boolean := coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true';
  v_after uuid; v_read integer; v_waiting integer := 0;
BEGIN
  IF v_organization IS NULL THEN SELECT o.operator_id INTO v_organization FROM operations o WHERE o.id=p_operation; END IF;
  SELECT o.name INTO v_name FROM organizations o WHERE o.id=v_organization AND o.status='active';
  IF v_name IS NULL OR v_actor IS NULL THEN RETURN; END IF;

  -- Learners outside a program's ages: how many wait, for whoever may decide.
  RETURN QUERY
  WITH asked AS MATERIALIZED (
    SELECT e.class_id,count(*)::integer AS waiting,min(e.requested_at) AS since FROM program_age_exceptions e
    WHERE e.organization_id=v_organization AND e.state='requested' GROUP BY e.class_id
  )
  SELECT 'age-exceptions:'||o.id,'age-exceptions','site-leader',o.id,o.name,NULL::text,NULL::uuid,NULL::text,sum(q.waiting)::integer,NULL::integer,
    NULL::timestamptz,NULL::date,min(q.since),o.id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM asked q JOIN classes c ON c.id=q.class_id JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
  WHERE o.id=ANY(v_operations) AND becomuna_auth.program_exception_may_decide(q.class_id) GROUP BY o.id,o.name;

  -- Reported messages, for the managers who are not part of the conversation.
  RETURN QUERY
  WITH report AS MATERIALIZED (
    SELECT r.message_id,r.reporter_id,r.reported_at FROM communication_message_reports r WHERE r.organization_id=v_organization AND r.state='open'
  )
  SELECT 'message-reports:'||v_organization,'message-reports','site-leader',v_organization,v_name,NULL::text,NULL::uuid,NULL::text,q.n,NULL::integer,
    NULL::timestamptz,NULL::date,q.since,(SELECT o.id FROM operations o WHERE o.id=ANY(v_operations) AND o.operator_id=v_organization ORDER BY o.id LIMIT 1),
    NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM (SELECT count(*)::integer AS n,min(r.reported_at) AS since FROM report r
    WHERE EXISTS (SELECT 1 FROM becomuna_auth.message_report_reviewers(v_organization,r.message_id,r.reporter_id,v_actor))) q WHERE q.n>0;

  -- Health updates, support requests and custody requests: how many, for the
  -- people who are told about each. No name, no learner and no detail.
  RETURN QUERY
  WITH item AS MATERIALIZED (
    SELECT 'health' AS need,'health.update.submitted' AS event,u.operation_id,u.actor_id AS sender,u.learner_id,u.created_at AS since
    FROM guardian_health_updates u WHERE u.state='pending' AND u.operation_id=ANY(v_operations)
    UNION ALL
    SELECT 'support','support.referral.submitted',r.operation_id,r.referred_by,r.person_id,r.created_at
    FROM support_referrals r WHERE r.state='open' AND r.operation_id=ANY(v_operations) AND (r.assigned_to IS NULL OR r.assigned_to=v_actor)
    UNION ALL
    SELECT 'custody','custody.release.requested',r.operation_id,r.requested_by,h.dependent_id,r.requested_at
    FROM custody_hold_releases r JOIN custody_holds h ON h.id=r.hold_id
    WHERE r.state='requested' AND r.operation_id=ANY(v_operations) AND (h.valid_to IS NULL OR h.valid_to>now())
  )
  SELECT 'care-requests:'||i.need||':'||o.id,'care-requests','student-services',o.id,o.name,NULL::text,NULL::uuid,i.need,count(*)::integer,NULL::integer,
    NULL::timestamptz,NULL::date,min(i.since),o.id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM item i JOIN operations o ON o.id=i.operation_id
  WHERE v_actor IN (SELECT p FROM becomuna_auth.care_item_people(i.event,i.operation_id,i.sender,i.learner_id,false) p) GROUP BY i.need,o.id,o.name;

  -- Staff qualifications to check, and those that end within 60 days with
  -- nothing newer of the same kind.
  RETURN QUERY
  WITH held AS MATERIALIZED (
    SELECT q.id,q.person_id,q.title,q.kind,q.state,q.valid_to,q.created_at FROM professional_qualifications q
    WHERE q.organization_id=v_organization AND cardinality(v_operations)>0 AND q.person_id<>v_actor AND (q.state='pending' OR (q.state='verified' AND q.valid_to<=now()+interval '60 days'
      AND NOT EXISTS (SELECT 1 FROM professional_qualifications n WHERE n.organization_id=q.organization_id AND n.person_id=q.person_id AND n.kind=q.kind
        AND n.state='verified' AND n.id<>q.id AND (n.title IS NOT DISTINCT FROM q.title) AND (n.valid_to IS NULL OR n.valid_to>q.valid_to))))
  )
  SELECT 'qualifications:'||h.id,'qualifications','site-leader',h.id,coalesce(h.title,'Qualification'),NULL::text,h.person_id,
    CASE WHEN h.state='pending' THEN 'check' WHEN h.valid_to<=now() THEN 'ended' ELSE 'ending' END,NULL::integer,NULL::integer,
    CASE WHEN h.state<>'pending' THEN h.valid_to END,NULL::date,h.created_at,
    (SELECT o.id FROM operations o WHERE o.id=ANY(v_operations) AND o.operator_id=v_organization ORDER BY o.id LIMIT 1),NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM held h WHERE EXISTS (SELECT 1 FROM role_assignments ra WHERE ra.person_id=h.person_id AND ra.revoked_at IS NULL
    AND (ra.valid_to IS NULL OR ra.valid_to>now()) AND becomuna_auth.organization_of_ref(ra.scope_id)=v_organization
    AND becomuna_auth.actor_covers(ra.scope_id,'manage_organization'));

  -- Site documents that end soon or have ended, unless a newer one is there.
  RETURN QUERY
  WITH place AS MATERIALIZED (
    SELECT s.id,s.name FROM sites s JOIN entity_refs r ON r.site_id=s.id AND r.kind='site'
    WHERE s.owner_id=v_organization AND s.status IN ('draft','active') AND (v_wide OR EXISTS (SELECT 1 FROM operation_sites l
      WHERE l.site_id=s.id AND l.operation_id=ANY(v_operations) AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())))
      AND becomuna_auth.actor_covers(r.id,'manage_organization')
  )
  SELECT 'site-documents:'||x.id,'site-documents','site-leader',x.id,x.title,p.name,NULL::uuid,
    becomuna_auth.site_compliance_status(x.expires_on,x.remind_days,p_today),NULL::integer,NULL::integer,
    p_day_start+(x.expires_on-p_today)*interval '24 hours'+interval '12 hours',x.expires_on,NULL::timestamptz,NULL::uuid,NULL::uuid,NULL::uuid,p.id,NULL::uuid
  FROM place p JOIN site_compliance_documents x ON x.site_id=p.id AND x.organization_id=v_organization AND x.archived_at IS NULL
  WHERE becomuna_auth.site_compliance_status(x.expires_on,x.remind_days,p_today)<>'valid'
    AND NOT EXISTS (SELECT 1 FROM site_compliance_documents n WHERE n.site_id=x.site_id AND n.document_type=x.document_type AND n.title=x.title
      AND n.archived_at IS NULL AND n.id<>x.id AND (n.expires_on IS NULL OR n.expires_on>x.expires_on));

  -- Money the organization owes an answer about. The pages need the whole
  -- organization selected.
  IF v_wide AND v_selected AND becomuna_auth.actor_has_organization_permission(v_organization,'write_finance') THEN
    RETURN QUERY
    SELECT 'disputes:'||x.id,'disputes','finance',x.id,v_name,NULL::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer,
      x.evidence_due_by,NULL::date,x.opened_at,(SELECT o.id FROM operations o WHERE o.id=ANY(v_operations) ORDER BY o.id LIMIT 1),NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM payment_disputes x WHERE x.state IN ('needs_response','warning_needs_response') AND EXISTS (
      SELECT 1 FROM payments p JOIN invoice_lines l ON l.invoice_id=p.invoice_id JOIN financial_obligations b ON b.id=l.obligation_id AND b.issuer_id=v_organization
      JOIN purchase_order_lines pl ON b.reference='purchase-line:'||pl.id::text JOIN purchase_orders po ON po.id=pl.order_id
      WHERE p.id=x.payment_id AND po.seller_organization_id=v_organization AND po.buyer_person_id=b.payer_person_id);

    -- What a supplier earned, ready for the seller to approve or correct, by
    -- the list the page reads, all of its pages.
    IF EXISTS (SELECT 1 FROM partner_payables) THEN
      LOOP
        SELECT count(*)::integer,(array_agg(q.payable_id ORDER BY q.payable_id DESC))[1],
          v_waiting+(count(*) FILTER (WHERE q.distributor_id=v_organization AND ((q.state='pending' AND (q.amount<>q.expected_amount
            OR (NOT q.reconciliation_required AND q.amount>0))) OR (q.state='approved' AND q.amount>q.expected_amount))))::integer
        INTO v_read,v_after,v_waiting
        FROM becomuna_auth.list_curriculum_supplier_payables(p_session,p_digest,v_organization,101,v_after) q;
        EXIT WHEN v_read<101;
      END LOOP;
      IF v_waiting>0 THEN
        RETURN QUERY SELECT 'supplier-payables:'||v_organization,'supplier-payables','finance',v_organization,v_name,NULL::text,NULL::uuid,NULL::text,v_waiting,NULL::integer,
          NULL::timestamptz,NULL::date,NULL::timestamptz,(SELECT o.id FROM operations o WHERE o.id=ANY(v_operations) ORDER BY o.id LIMIT 1),NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid;
      END IF;
    END IF;
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.office_review_rows(uuid,text,uuid,date,timestamptz) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.my_work_items(
  p_session uuid, p_digest text, p_operation uuid, p_site_only boolean,
  p_today date, p_day_start timestamptz, p_day_end timestamptz, p_kind text,
  p_limit integer, p_after_dated boolean, p_after_at timestamptz, p_after_key text
) RETURNS TABLE(items jsonb, counts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_operation IS NOT NULL THEN PERFORM becomuna_auth.require_workspace_operation(p_operation); END IF;
  IF p_today IS NULL OR p_day_start IS NULL OR p_day_end IS NULL
    OR p_day_end-p_day_start NOT BETWEEN interval '22 hours' AND interval '26 hours'
    OR now() NOT BETWEEN p_day_start-interval '2 days' AND p_day_end+interval '2 days'
    OR abs(p_today-(p_day_start AT TIME ZONE 'UTC')::date)>1 THEN
    RAISE EXCEPTION 'the day is not valid' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY
  WITH found AS MATERIALIZED (
    SELECT * FROM becomuna_auth.staff_work_rows(p_session,p_digest,p_operation,coalesce(p_site_only,false),p_today,p_day_start,p_day_end)
    UNION ALL
    SELECT * FROM becomuna_auth.personal_work_rows(p_session,p_digest,p_operation,p_today,p_day_start,p_day_end)
    UNION ALL
    SELECT * FROM becomuna_auth.personal_next_rows(p_operation)
    UNION ALL
    SELECT * FROM becomuna_auth.teaching_review_rows(p_operation,p_today,p_day_start)
    UNION ALL
    SELECT * FROM becomuna_auth.enrollment_review_rows(p_operation,coalesce(p_site_only,false),p_today,p_day_start)
    UNION ALL
    SELECT * FROM becomuna_auth.office_review_rows(p_session,p_digest,p_operation,p_today,p_day_start)
  ), placed AS MATERIALIZED (
    SELECT f.*,f.due_at IS NOT NULL AS dated,coalesce(f.due_at,f.since,'-infinity') AS at,CASE
      WHEN f.due_at IS NULL THEN 'waiting' WHEN f.due_at<p_day_start THEN 'overdue'
      WHEN f.due_at<p_day_end THEN 'today' ELSE 'upcoming' END AS urgency
    FROM found f
  ), page AS (
    SELECT p.* FROM placed p
    WHERE (p_kind IS NULL OR p.kind=p_kind)
      AND (p_after_key IS NULL OR (NOT p.dated,p.at,p.item_key COLLATE "C")>(NOT p_after_dated,coalesce(p_after_at,'-infinity'),p_after_key COLLATE "C"))
    ORDER BY NOT p.dated,p.at,p.item_key COLLATE "C"
    LIMIT greatest(1,least(coalesce(p_limit,50),101))
  )
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object(
      'key',p.item_key,'kind',p.kind,'role',p.role,'urgency',p.urgency,'recordId',p.record_id,
      'title',p.title,'context',p.context,'state',p.state,'count',p.amount,'total',p.total,
      'dueAt',p.due_at,'dueOn',p.due_on,'since',p.since,
      'personId',p.person_id,'personName',nullif(concat_ws(' ',person.given_name,person.family_name),''),
      'organizationId',o.id,'organizationName',o.name,'operationId',p.operation_id,
      'classId',p.class_id,'deploymentId',p.deployment_id,'siteId',p.site_id,'launchId',p.launch_id,
      'dated',p.dated,'at',CASE WHEN isfinite(p.at) THEN to_char(p.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END)
      ORDER BY NOT p.dated,p.at,p.item_key COLLATE "C")
    FROM page p LEFT JOIN persons person ON person.id=p.person_id
    LEFT JOIN operations op ON op.id=p.operation_id LEFT JOIN sites place ON place.id=p.site_id
    LEFT JOIN organizations o ON o.id=coalesce(op.operator_id,place.owner_id)),'[]'::jsonb),
    coalesce((SELECT jsonb_agg(jsonb_build_object('kind',k.kind,'count',k.n,'overdue',k.overdue,'today',k.today,
        'upcoming',k.upcoming,'waiting',k.waiting) ORDER BY k.kind)
      FROM (SELECT p.kind,count(*) AS n,count(*) FILTER (WHERE p.urgency='overdue') AS overdue,
          count(*) FILTER (WHERE p.urgency='today') AS today,count(*) FILTER (WHERE p.urgency='upcoming') AS upcoming,
          count(*) FILTER (WHERE p.urgency='waiting') AS waiting
        FROM placed p GROUP BY p.kind) k),'[]'::jsonb);
END $$;
