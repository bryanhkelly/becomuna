-- 0302-teaching-follow-up: what a teacher needs to see who falls behind, act
-- on it, and prepare a session, without leaving the class.
-- 1. A teacher's notes on following up with a learner, with a day to look
--    again. One new table, read only by the class's own teachers.
-- 2. What a teacher does differently for one learner: extra days for every
--    assignment, and choices from a fixed list. One new table. There is no
--    place for a reason, because a reason can reveal a support need.
--    Extra days become the same later date a teacher can already give by hand
--    (work_reopenings), so handing in, missing work, grades and My Learning
--    follow it with no rule of their own.
-- 3. One read of a class: what each learner still has to hand in (the same
--    rule as My Learning), lessons finished, sessions missed and work to mark.
-- 4. Lesson plans a teacher keeps, shares in the organization and uses for
--    sessions, with a note on how the session went. Two new tables.
-- 5. learner_assignment_work: a later date given before the due time is a due
--    date, not reopened work, and a result released after it settles the work.
-- Changes no existing row.

CREATE TABLE public.class_follow_ups (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  class_enrollment_id uuid NOT NULL REFERENCES public.class_enrollments(id),
  author_id uuid NOT NULL REFERENCES public.persons(id),
  kind text NOT NULL,
  note text NOT NULL,
  check_on date,
  closed_at timestamptz,
  closed_by uuid REFERENCES public.persons(id),
  CONSTRAINT class_follow_ups_kind_check CHECK (kind IN ('message','call','conversation','meeting','note')),
  CONSTRAINT class_follow_ups_note_check CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  CONSTRAINT class_follow_ups_closed_check CHECK ((closed_at IS NULL) = (closed_by IS NULL) AND (closed_at IS NULL OR check_on IS NOT NULL))
);
COMMENT ON TABLE public.class_follow_ups IS 'What a teacher did to follow up with a learner of a class, and when to look again';
CREATE INDEX class_follow_ups_enrollment_idx ON public.class_follow_ups (class_enrollment_id, created_at);
CREATE INDEX class_follow_ups_author_idx ON public.class_follow_ups (author_id);
CREATE INDEX class_follow_ups_closed_by_idx ON public.class_follow_ups (closed_by);

CREATE TABLE public.class_learning_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  class_enrollment_id uuid NOT NULL REFERENCES public.class_enrollments(id),
  extra_days integer NOT NULL,
  adjustments text[] NOT NULL,
  revision integer NOT NULL,
  set_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_learning_adjustments_class_enrollment_id_key UNIQUE (class_enrollment_id),
  CONSTRAINT class_learning_adjustments_extra_days_check CHECK (extra_days BETWEEN 0 AND 60),
  CONSTRAINT class_learning_adjustments_revision_check CHECK (revision >= 1),
  CONSTRAINT class_learning_adjustments_adjustments_check CHECK (array_position(adjustments, NULL) IS NULL AND adjustments <@ ARRAY[
    'quiet_space','breaks','read_aloud','large_print','captions','written_instructions','shared_notes','spoken_answers','assistive_technology'])
);
COMMENT ON TABLE public.class_learning_adjustments IS 'What a teacher does differently for one learner of a class, never why';
CREATE INDEX class_learning_adjustments_set_by_idx ON public.class_learning_adjustments (set_by);

CREATE TABLE public.lesson_plans (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  owner_id uuid NOT NULL REFERENCES public.persons(id),
  title text NOT NULL,
  minutes integer,
  goals text NOT NULL DEFAULT '',
  steps text NOT NULL DEFAULT '',
  materials text NOT NULL DEFAULT '',
  support text NOT NULL DEFAULT '',
  stretch text NOT NULL DEFAULT '',
  shared boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CONSTRAINT lesson_plans_title_check CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT lesson_plans_minutes_check CHECK (minutes BETWEEN 1 AND 1440),
  CONSTRAINT lesson_plans_text_check CHECK (greatest(length(goals), length(steps), length(materials), length(support), length(stretch)) <= 10000),
  CONSTRAINT lesson_plans_revision_check CHECK (revision >= 1)
);
COMMENT ON TABLE public.lesson_plans IS 'A plan for a class session that its author can use again and share with teachers of the organization';
CREATE INDEX lesson_plans_organization_idx ON public.lesson_plans (organization_id);
CREATE INDEX lesson_plans_owner_idx ON public.lesson_plans (owner_id);

CREATE TABLE public.class_session_lesson_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  session_id uuid NOT NULL REFERENCES public.class_sessions(id),
  lesson_plan_id uuid REFERENCES public.lesson_plans(id),
  reflection text,
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_session_lesson_plans_session_id_key UNIQUE (session_id),
  CONSTRAINT class_session_lesson_plans_reflection_check CHECK (reflection IS NULL OR length(btrim(reflection)) BETWEEN 1 AND 4000)
);
COMMENT ON TABLE public.class_session_lesson_plans IS 'The plan used for a class session and how it went';
CREATE INDEX class_session_lesson_plans_plan_idx ON public.class_session_lesson_plans (lesson_plan_id);
CREATE INDEX class_session_lesson_plans_updated_by_idx ON public.class_session_lesson_plans (updated_by);

ALTER TABLE public.class_follow_ups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_learning_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_session_lesson_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_follow_ups, public.class_learning_adjustments, public.lesson_plans, public.class_session_lesson_plans
  FROM PUBLIC, becomuna_app;

-- As 0296, with a later date given before the due time counted as the due
-- date, and a result released after the later date was given settling the work.
CREATE OR REPLACE FUNCTION becomuna_auth.learner_assignment_work(
  p_person uuid, p_missed_since timestamptz, p_until timestamptz
) RETURNS TABLE (
  assignment_id uuid, class_id uuid, class_enrollment_id uuid, operation_id uuid,
  title text, class_title text, need text, due_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH assigned AS (
    SELECT a.*,ar.id AS recipient_id,rev.id AS revision_id,o.submit_by,
      o.submission_id IS NULL AND o.created_at<a.due_at AS extended,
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
        JOIN LATERAL (SELECT v.disposition,v.released_at FROM evaluation_revisions v WHERE v.evaluation_id=e.id AND v.released_at IS NOT NULL
          ORDER BY v.revision DESC LIMIT 1) h ON h.disposition<>'missing'
        WHERE i.assignment_id=a.assignment_id AND i.administration_key='none' AND (o.id IS NULL OR h.released_at>o.created_at))
  ), judged AS (
    SELECT a.*,CASE
      WHEN a.submit_by IS NOT NULL AND a.extended AND a.sent IS NULL THEN 'due'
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

-- Gives one learner the later date their extra days make for one assignment.
-- Nothing changes once they handed it in, or when they already have as long.
CREATE FUNCTION becomuna_auth.apply_extra_days(p_recipient uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_until timestamptz; v_by uuid;
BEGIN
  SELECT ((rev.due_at AT TIME ZONE z.tz) + make_interval(days => adj.extra_days)) AT TIME ZONE z.tz, adj.set_by INTO v_until, v_by
  FROM assignment_recipients ar JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN class_learning_adjustments adj ON adj.class_enrollment_id = ce.id AND adj.extra_days > 0
  CROSS JOIN LATERAL (SELECT becomuna_auth.school_office_timezone(ce.operation_id) AS tz) z
  WHERE ar.id = p_recipient AND rev.published_at IS NOT NULL AND rev.due_at IS NOT NULL;
  IF v_until IS NULL OR v_until <= now()
    OR EXISTS (SELECT 1 FROM submissions s WHERE s.recipient_id = p_recipient AND s.state IN ('submitted','reviewed','returned'))
    OR EXISTS (SELECT 1 FROM work_reopenings o WHERE o.id = becomuna_auth.open_reopening(p_recipient) AND o.submit_by >= v_until) THEN
    RETURN;
  END IF;
  -- A date the teacher chooses for this learner in the same change counts
  -- instead, so this one is a second older.
  INSERT INTO work_reopenings(id, created_at, recipient_id, reopened_by, note, submit_by)
  VALUES (gen_random_uuid(), now() - interval '1 second', p_recipient, v_by, 'You have extra time for this assignment.', v_until);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.apply_extra_days(uuid) FROM PUBLIC, becomuna_app;

-- Extra days reach work published, given or moved to another date later on.
CREATE FUNCTION becomuna_auth.assignment_extra_days() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'assignment_recipients' THEN
    PERFORM becomuna_auth.apply_extra_days(NEW.id);
  ELSE
    PERFORM becomuna_auth.apply_extra_days(ar.id) FROM assignment_recipients ar
    JOIN class_learning_adjustments adj ON adj.class_enrollment_id = ar.class_enrollment_id AND adj.extra_days > 0
    WHERE ar.assignment_revision_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.assignment_extra_days() FROM PUBLIC, becomuna_app;
CREATE TRIGGER assignment_recipients_extra_days AFTER INSERT OR UPDATE OF assignment_revision_id ON public.assignment_recipients
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.assignment_extra_days();
CREATE TRIGGER assignment_revisions_extra_days AFTER UPDATE OF published_at ON public.assignment_revisions
  FOR EACH ROW WHEN (OLD.published_at IS NULL AND NEW.published_at IS NOT NULL) EXECUTE FUNCTION becomuna_auth.assignment_extra_days();

-- Someone learning now in a class the signed-in person teaches now.
CREATE FUNCTION becomuna_auth.require_class_learner(p_session uuid, p_digest text, p_class uuid, p_enrollment uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT becomuna_auth.actor_teaches_class(p_class) OR NOT EXISTS (
    SELECT 1 FROM class_enrollments WHERE id = p_enrollment AND class_id = p_class AND state = 'active') THEN
    RAISE EXCEPTION 'class learner is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_class_learner(uuid,text,uuid,uuid) FROM PUBLIC, becomuna_app;

-- How each learner of the class is doing, for its teachers. It says only what
-- they may already open: names and work of their class while they teach it;
-- attendance under the rule of the session's own attendance list; lessons
-- finished and the grade only with the access the roster and the gradebook
-- need, and null without it. Nothing from the learner's other classes, their
-- notes or where they left off.
CREATE FUNCTION becomuna_auth.class_learner_progress(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL)
RETURNS TABLE (
  class_enrollment_id uuid, person_id uuid, given_name text, family_name text, starts_at timestamptz,
  open_work jsonb, open_count integer, overdue_count integer, to_mark_count integer,
  grade_percentage numeric, grade_label text,
  activity_count integer, completed_activity_count integer, next_activity jsonb,
  recorded_sessions integer, missed_sessions integer, missed jsonb, last_active_at timestamptz,
  extra_days integer, adjustments text[], adjustment_revision integer,
  last_follow_up_at timestamptz, check_on date, check_due boolean
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH roster AS MATERIALIZED (
    SELECT ce.*, p.given_name, p.family_name FROM class_enrollments ce JOIN persons p ON p.id = ce.person_id
    WHERE ce.class_id = p_class AND ce.state = 'active' AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
      AND (p_after IS NULL OR ce.id > p_after) AND (SELECT becomuna_auth.actor_teaches_class(p_class))
    ORDER BY ce.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101))
  ), step AS MATERIALIZED (
    SELECT a.id, a.title, l.title AS lesson_title, row_number() OVER (ORDER BY u.position, u.id, l.position, l.id, a.position, a.id) AS place
    FROM class_curriculum_adoptions cca JOIN course_adoptions ca ON ca.id = cca.adoption_id
    JOIN course_units u ON u.course_version_id = ca.course_version_id JOIN lessons l ON l.unit_id = u.id JOIN activities a ON a.lesson_id = l.id
    WHERE cca.class_id = p_class AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
  ), done AS MATERIALIZED (
    SELECT DISTINCT r.id AS enrollment_id, x.activity_id FROM roster r
    JOIN class_enrollments own ON own.class_id = p_class AND own.person_id = r.person_id
    JOIN activity_completions x ON x.class_enrollment_id = own.id
  ), work AS MATERIALIZED (
    SELECT r.id AS enrollment_id, w.assignment_id, w.title, w.need, w.due_at, w.need IN ('missing','past_due') AS overdue,
      (SELECT e.id FROM gradebook_items i JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = r.id
        WHERE i.assignment_id = w.assignment_id AND i.administration_key = 'none' LIMIT 1) AS evaluation_id,
      row_number() OVER (PARTITION BY r.id ORDER BY w.need NOT IN ('missing','past_due'), w.due_at, w.title, w.assignment_id) AS place
    FROM roster r CROSS JOIN LATERAL becomuna_auth.learner_assignment_work(r.person_id, now() - interval '1 year', now() + interval '14 days') w
    WHERE w.class_enrollment_id = r.id
  ), sent AS MATERIALIZED (
    SELECT r.id AS enrollment_id, s.state, sr.submitted_at, e.id AS evaluation_id
    FROM roster r JOIN assignment_recipients ar ON ar.class_enrollment_id = r.id
    JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id JOIN assignments a ON a.id = rev.assignment_id AND a.state <> 'withdrawn'
    JOIN submissions s ON s.recipient_id = ar.id
    JOIN LATERAL (SELECT x.submitted_at FROM submission_revisions x WHERE x.submission_id = s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
    LEFT JOIN gradebook_items i ON i.assignment_id = a.id AND i.class_id = p_class AND i.administration_key = 'none'
    LEFT JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = r.id
  ), to_mark AS (
    -- The rule the Work queue uses for submissions to grade.
    SELECT s.enrollment_id, count(*) AS n FROM sent s
    LEFT JOIN LATERAL (SELECT v.id, v.released_at FROM evaluation_revisions v WHERE v.evaluation_id = s.evaluation_id ORDER BY v.revision DESC LIMIT 1) head ON true
    WHERE s.state = 'submitted' AND (head.id IS NULL OR s.submitted_at > head.released_at
      OR (head.released_at IS NULL AND EXISTS (SELECT 1 FROM sent o WHERE o.evaluation_id = s.evaluation_id AND o.state = 'returned' AND o.submitted_at < s.submitted_at)))
    GROUP BY s.enrollment_id
  ), reach AS MATERIALIZED (
    SELECT r.id AS enrollment_id,
      (SELECT becomuna_auth.has_role_permission(r.operation_id, r.deployment_id, r.class_id, 'manage_delivery'))
        OR becomuna_auth.effective_grant(r.person_id, r.operation_id, r.deployment_id, r.class_id, 'write_attendance') AS own_sessions,
      becomuna_auth.effective_grant(r.person_id, r.operation_id, r.deployment_id, r.class_id, 'read_attendance') AS every_session,
      becomuna_auth.effective_grant(r.person_id, r.operation_id, r.deployment_id, r.class_id, 'read_learner') AS lessons
    FROM roster r
  ), marked AS MATERIALIZED (
    SELECT r.enrollment_id, cs.id AS session_id, ev.title, ev.starts_at, att.state,
      row_number() OVER (PARTITION BY r.enrollment_id, att.state = 'absent' ORDER BY ev.starts_at DESC, cs.id) AS place
    FROM reach r JOIN session_participants sp ON sp.class_enrollment_id = r.enrollment_id
    JOIN session_attendance att ON att.participant_id = sp.id AND att.is_current
    JOIN class_sessions cs ON cs.id = sp.session_id AND cs.state <> 'cancelled' JOIN calendar_events ev ON ev.id = cs.event_id
    WHERE r.every_session OR (r.own_sessions AND EXISTS (SELECT 1 FROM session_staff ss
      WHERE ss.session_id = cs.id AND ss.person_id = becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator')))
  )
  SELECT r.id, r.person_id, r.given_name, r.family_name, r.starts_at,
    coalesce((SELECT jsonb_agg(jsonb_build_object('assignmentId', w.assignment_id, 'evaluationId', w.evaluation_id, 'title', w.title,
      'need', w.need, 'overdue', w.overdue, 'dueAt', w.due_at) ORDER BY w.place) FROM work w WHERE w.enrollment_id = r.id AND w.place <= 5), '[]'),
    (SELECT count(*)::integer FROM work w WHERE w.enrollment_id = r.id),
    (SELECT count(*)::integer FROM work w WHERE w.enrollment_id = r.id AND w.overdue),
    coalesce((SELECT m.n::integer FROM to_mark m WHERE m.enrollment_id = r.id), 0),
    g.percentage, g.label,
    CASE WHEN x.lessons THEN (SELECT count(*)::integer FROM step) END,
    CASE WHEN x.lessons THEN (SELECT count(*)::integer FROM done d JOIN step s ON s.id = d.activity_id WHERE d.enrollment_id = r.id) END,
    (SELECT jsonb_build_object('activityId', s.id, 'title', s.title, 'lessonTitle', s.lesson_title) FROM step s
      WHERE x.lessons AND NOT EXISTS (SELECT 1 FROM done d WHERE d.enrollment_id = r.id AND d.activity_id = s.id) ORDER BY s.place LIMIT 1),
    CASE WHEN x.every_session OR x.own_sessions THEN (SELECT count(*)::integer FROM marked m WHERE m.enrollment_id = r.id) END,
    CASE WHEN x.every_session OR x.own_sessions THEN (SELECT count(*)::integer FROM marked m WHERE m.enrollment_id = r.id AND m.state = 'absent') END,
    coalesce((SELECT jsonb_agg(jsonb_build_object('occurrenceId', m.session_id, 'title', m.title, 'startsAt', m.starts_at) ORDER BY m.place)
      FROM marked m WHERE m.enrollment_id = r.id AND m.state = 'absent' AND m.place <= 3), '[]'),
    greatest((SELECT max(s.submitted_at) FROM sent s WHERE s.enrollment_id = r.id),
      (SELECT max(c.completed_at) FROM activity_completions c WHERE x.lessons AND c.class_enrollment_id = r.id),
      (SELECT max(m.starts_at) FROM marked m WHERE m.enrollment_id = r.id AND m.state IN ('present','late','partial')),
      (SELECT max(coalesce(t.submitted_at, t.started_at)) FROM assessment_attempts t WHERE x.lessons AND t.class_enrollment_id = r.id AND t.state <> 'voided')),
    coalesce(adj.extra_days, 0), coalesce(adj.adjustments, '{}'), coalesce(adj.revision, 0),
    (SELECT max(f.created_at) FROM class_follow_ups f WHERE f.class_enrollment_id = r.id),
    look.check_on, coalesce(look.check_on <= (now() AT TIME ZONE becomuna_auth.school_office_timezone(r.operation_id))::date, false)
  FROM roster r JOIN reach x ON x.enrollment_id = r.id LEFT JOIN class_learning_adjustments adj ON adj.class_enrollment_id = r.id
  LEFT JOIN LATERAL (SELECT f.check_on FROM class_follow_ups f WHERE f.class_enrollment_id = r.id AND f.check_on IS NOT NULL AND f.closed_at IS NULL
    ORDER BY f.check_on LIMIT 1) look ON true
  LEFT JOIN LATERAL (SELECT c.percentage, c.label FROM becomuna_auth.class_current_grade(r.id, false) c
    WHERE r.credit_mode <> 'audit' AND becomuna_auth.effective_grant(r.person_id, r.operation_id, r.deployment_id, r.class_id, 'read_gradebook')) g ON true
  ORDER BY r.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_learner_progress(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_learner_progress(uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.class_follow_up_history(p_class uuid, p_enrollment uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL)
RETURNS TABLE (id uuid, created_at timestamptz, kind text, note text, author_name text, check_on date, closed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT f.id, f.created_at, f.kind, f.note, concat_ws(' ', p.given_name, p.family_name), f.check_on, f.closed_at
  FROM class_enrollments ce JOIN class_follow_ups f ON f.class_enrollment_id = ce.id JOIN persons p ON p.id = f.author_id
  WHERE ce.id = p_enrollment AND ce.class_id = p_class AND becomuna_auth.actor_teaches_class(p_class)
    AND (p_after IS NULL OR (f.created_at, f.id) < (SELECT x.created_at, x.id FROM class_follow_ups x WHERE x.id = p_after AND x.class_enrollment_id = ce.id))
  ORDER BY f.created_at DESC, f.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_follow_up_history(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_follow_up_history(uuid,uuid,integer,uuid) TO becomuna_app;

-- Writes down what was done. It settles any earlier day to look again.
CREATE FUNCTION becomuna_auth.record_class_follow_up(
  p_session uuid, p_digest text, p_class uuid, p_enrollment uuid, p_follow_up uuid, p_kind text, p_note text, p_check_on date
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_class_learner(p_session, p_digest, p_class, p_enrollment);
  v_prior class_follow_ups%ROWTYPE; v_today date;
BEGIN
  SELECT * INTO v_prior FROM class_follow_ups WHERE id = p_follow_up;
  IF FOUND THEN
    IF v_prior.class_enrollment_id = p_enrollment AND v_prior.author_id = v_actor AND v_prior.kind = p_kind
      AND v_prior.note = btrim(p_note) AND v_prior.check_on IS NOT DISTINCT FROM p_check_on THEN RETURN p_follow_up; END IF;
    RAISE EXCEPTION 'follow-up replay conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT (now() AT TIME ZONE becomuna_auth.school_office_timezone(ce.operation_id))::date INTO v_today FROM class_enrollments ce WHERE ce.id = p_enrollment;
  IF p_check_on < v_today OR p_check_on > v_today + 366 THEN
    RAISE EXCEPTION 'choose a day from today to a year ahead' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE class_follow_ups SET closed_at = now(), closed_by = v_actor
  WHERE class_enrollment_id = p_enrollment AND check_on IS NOT NULL AND closed_at IS NULL;
  INSERT INTO class_follow_ups(id, class_enrollment_id, author_id, kind, note, check_on)
  VALUES (p_follow_up, p_enrollment, v_actor, p_kind, btrim(p_note), p_check_on);
  RETURN p_follow_up;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_class_follow_up(uuid,text,uuid,uuid,uuid,text,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_class_follow_up(uuid,text,uuid,uuid,uuid,text,text,date) TO becomuna_app;

CREATE FUNCTION becomuna_auth.set_class_learning_adjustment(
  p_session uuid, p_digest text, p_class uuid, p_enrollment uuid, p_expected_revision integer, p_extra_days integer, p_adjustments text[]
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_class_learner(p_session, p_digest, p_class, p_enrollment);
  v_now class_learning_adjustments%ROWTYPE; v_chosen text[]; v_revision integer;
BEGIN
  SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_chosen FROM unnest(p_adjustments) x;
  PERFORM 1 FROM class_enrollments WHERE id = p_enrollment FOR UPDATE;
  SELECT * INTO v_now FROM class_learning_adjustments WHERE class_enrollment_id = p_enrollment;
  IF v_now.extra_days = p_extra_days AND v_now.adjustments = v_chosen AND v_now.revision IN (p_expected_revision, p_expected_revision + 1) THEN
    RETURN v_now.revision;
  END IF;
  IF coalesce(v_now.revision, 0) <> p_expected_revision THEN
    RAISE EXCEPTION 'learning adjustment revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  INSERT INTO class_learning_adjustments AS a (class_enrollment_id, extra_days, adjustments, revision, set_by)
  VALUES (p_enrollment, p_extra_days, v_chosen, 1, v_actor)
  ON CONFLICT (class_enrollment_id) DO UPDATE SET extra_days = excluded.extra_days, adjustments = excluded.adjustments,
    revision = a.revision + 1, set_by = excluded.set_by, updated_at = now()
  RETURNING a.revision INTO v_revision;
  PERFORM becomuna_auth.apply_extra_days(ar.id) FROM assignment_recipients ar
  JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id JOIN assignments a ON a.id = rev.assignment_id AND a.state = 'published'
  WHERE ar.class_enrollment_id = p_enrollment AND rev.published_at IS NOT NULL AND rev.due_at > now();
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), v_actor, 'class.learning_adjustment_set', 'class_enrollment', p_enrollment, now(), jsonb_build_object('revision', v_revision), p_session);
  RETURN v_revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_class_learning_adjustment(uuid,text,uuid,uuid,integer,integer,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_class_learning_adjustment(uuid,text,uuid,uuid,integer,integer,text[]) TO becomuna_app;

-- The plans a teacher of the class may use: their own, those shared by
-- teachers of the same organization, and those already used in this class.
CREATE FUNCTION becomuna_auth.class_lesson_plans(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL)
RETURNS TABLE (id uuid, title text, minutes integer, goals text, steps text, materials text, support text, stretch text,
  shared boolean, revision integer, updated_at timestamptz, removed boolean, mine boolean, owner_name text, use_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH here AS MATERIALIZED (
    SELECT o.operator_id FROM classes c JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id
    WHERE c.id = p_class AND becomuna_auth.actor_teaches_class(p_class)
  )
  SELECT l.id, l.title, l.minutes, l.goals, l.steps, l.materials, l.support, l.stretch, l.shared, l.revision, l.updated_at, l.removed_at IS NOT NULL,
    l.owner_id = becomuna_auth.actor(), concat_ws(' ', p.given_name, p.family_name),
    (SELECT count(*)::integer FROM class_session_lesson_plans u WHERE u.lesson_plan_id = l.id)
  FROM here h JOIN lesson_plans l ON l.organization_id = h.operator_id JOIN persons p ON p.id = l.owner_id
  WHERE (p_after IS NULL OR l.id > p_after) AND ((l.removed_at IS NULL AND (l.shared OR l.owner_id = becomuna_auth.actor()))
    OR EXISTS (SELECT 1 FROM class_session_lesson_plans u JOIN class_sessions cs ON cs.id = u.session_id WHERE u.lesson_plan_id = l.id AND cs.class_id = p_class))
  ORDER BY l.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_lesson_plans(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_lesson_plans(uuid,integer,uuid) TO becomuna_app;

-- Writes a plan. Only its author changes it; someone else saves their own copy.
CREATE FUNCTION becomuna_auth.save_lesson_plan(
  p_session uuid, p_digest text, p_class uuid, p_plan uuid, p_expected_revision integer, p_title text, p_minutes integer,
  p_goals text, p_steps text, p_materials text, p_support text, p_stretch text, p_shared boolean
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_organization uuid; v_now lesson_plans%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.actor_teaches_class(p_class) THEN
    RAISE EXCEPTION 'lesson plan is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT o.operator_id INTO STRICT v_organization FROM classes c JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id WHERE c.id = p_class;
  SELECT * INTO v_now FROM lesson_plans WHERE id = p_plan FOR UPDATE;
  IF FOUND AND (v_now.owner_id <> v_actor OR v_now.organization_id <> v_organization OR v_now.removed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'lesson plan is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_now.revision = p_expected_revision + 1 AND ROW(v_now.title, v_now.minutes, v_now.goals, v_now.steps, v_now.materials, v_now.support, v_now.stretch, v_now.shared)
    IS NOT DISTINCT FROM ROW(btrim(p_title), p_minutes, p_goals, p_steps, p_materials, p_support, p_stretch, p_shared) THEN
    RETURN v_now.revision;
  END IF;
  IF coalesce(v_now.revision, 0) <> p_expected_revision THEN
    RAISE EXCEPTION 'lesson plan revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  INSERT INTO lesson_plans AS l (id, organization_id, owner_id, title, minutes, goals, steps, materials, support, stretch, shared)
  VALUES (p_plan, v_organization, v_actor, btrim(p_title), p_minutes, p_goals, p_steps, p_materials, p_support, p_stretch, p_shared)
  ON CONFLICT (id) DO UPDATE SET title = excluded.title, minutes = excluded.minutes, goals = excluded.goals, steps = excluded.steps,
    materials = excluded.materials, support = excluded.support, stretch = excluded.stretch, shared = excluded.shared,
    revision = l.revision + 1, updated_at = now();
  RETURN p_expected_revision + 1;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.save_lesson_plan(uuid,text,uuid,uuid,integer,text,integer,text,text,text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_lesson_plan(uuid,text,uuid,uuid,integer,text,integer,text,text,text,text,text,boolean) TO becomuna_app;

-- Takes a plan out of the library. Sessions that used it keep it.
CREATE FUNCTION becomuna_auth.remove_lesson_plan(p_session uuid, p_digest text, p_class uuid, p_plan uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_id uuid;
BEGIN
  UPDATE lesson_plans l SET removed_at = coalesce(l.removed_at, now()) FROM classes c JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id
  WHERE l.id = p_plan AND l.owner_id = v_actor AND c.id = p_class AND o.operator_id = l.organization_id AND becomuna_auth.actor_teaches_class(p_class)
  RETURNING l.id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'lesson plan is not available' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.remove_lesson_plan(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_lesson_plan(uuid,text,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.class_session_plans(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL)
RETURNS TABLE (occurrence_id uuid, title text, state text, starts_at timestamptz, ends_at timestamptz, timezone text, lesson_plan_id uuid, reflection text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT cs.id, ev.title, cs.state, ev.starts_at, ev.ends_at, becomuna_auth.event_time_zone(ev.id), u.lesson_plan_id, u.reflection
  FROM class_sessions cs JOIN calendar_events ev ON ev.id = cs.event_id LEFT JOIN class_session_lesson_plans u ON u.session_id = cs.id
  WHERE cs.class_id = p_class AND cs.state <> 'cancelled' AND (SELECT becomuna_auth.actor_teaches_class(p_class)) AND (p_after IS NULL OR cs.id > p_after)
  ORDER BY cs.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_plans(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_session_plans(uuid,integer,uuid) TO becomuna_app;

-- Chooses the plan for a session, or writes how it went. Each is changed only
-- when asked, so two teachers working on one session do not undo each other.
CREATE FUNCTION becomuna_auth.set_class_session_plan(
  p_session uuid, p_digest text, p_class uuid, p_occurrence uuid, p_change_plan boolean, p_plan uuid, p_change_reflection boolean, p_reflection text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT becomuna_auth.actor_teaches_class(p_class)
    OR NOT EXISTS (SELECT 1 FROM class_sessions WHERE id = p_occurrence AND class_id = p_class AND state <> 'cancelled')
    OR (p_change_plan AND p_plan IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM class_session_lesson_plans u WHERE u.session_id = p_occurrence AND u.lesson_plan_id = p_plan)
      AND NOT EXISTS (SELECT 1 FROM lesson_plans l JOIN operations o ON o.operator_id = l.organization_id
        JOIN deployments d ON d.operation_id = o.id JOIN classes c ON c.deployment_id = d.id AND c.id = p_class
        WHERE l.id = p_plan AND l.removed_at IS NULL AND (l.shared OR l.owner_id = v_actor))) THEN
    RAISE EXCEPTION 'class session or lesson plan is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO class_session_lesson_plans AS u (session_id, lesson_plan_id, reflection, updated_by)
  VALUES (p_occurrence, CASE WHEN p_change_plan THEN p_plan END, CASE WHEN p_change_reflection THEN nullif(btrim(p_reflection), '') END, v_actor)
  ON CONFLICT (session_id) DO UPDATE SET
    lesson_plan_id = CASE WHEN p_change_plan THEN excluded.lesson_plan_id ELSE u.lesson_plan_id END,
    reflection = CASE WHEN p_change_reflection THEN excluded.reflection ELSE u.reflection END,
    updated_by = v_actor, updated_at = now();
  RETURN p_occurrence;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_class_session_plan(uuid,text,uuid,uuid,boolean,uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_class_session_plan(uuid,text,uuid,uuid,boolean,uuid,boolean,text) TO becomuna_app;
