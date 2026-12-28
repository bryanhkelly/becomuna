-- Teaching and learning: answers with a clear key are scored in one step,
-- work can go back to a learner with a note, a teacher can have unsubmitted
-- work recorded as missing on its own, and a guardian who reads grades also
-- sees what was assigned.

-- A teacher lets one learner submit again: work returned for revision, or work
-- that was never submitted and is now accepted late.
CREATE TABLE public.work_reopenings (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  recipient_id uuid NOT NULL REFERENCES public.assignment_recipients(id),
  submission_id uuid REFERENCES public.submissions(id),
  reopened_by uuid NOT NULL REFERENCES public.persons(id),
  note text NOT NULL,
  submit_by timestamptz NOT NULL,
  CONSTRAINT work_reopenings_note_check CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  CONSTRAINT work_reopenings_period_check CHECK (submit_by > created_at)
);
CREATE INDEX work_reopenings_recipient_idx ON public.work_reopenings(recipient_id, created_at);
CREATE INDEX work_reopenings_submission_idx ON public.work_reopenings(submission_id);
CREATE INDEX work_reopenings_reopened_by_idx ON public.work_reopenings(reopened_by);

-- A class whose teacher has chosen automatic missing work. It covers work due
-- after the choice, so turning it on never marks old work.
CREATE TABLE public.class_missing_work_rules (
  class_id uuid PRIMARY KEY REFERENCES public.classes(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  set_by uuid NOT NULL REFERENCES public.persons(id),
  since timestamptz NOT NULL,
  after_hours integer NOT NULL,
  active boolean NOT NULL,
  CONSTRAINT class_missing_work_rules_hours_check CHECK (after_hours BETWEEN 0 AND 336)
);
CREATE INDEX class_missing_work_rules_set_by_idx ON public.class_missing_work_rules(set_by);

ALTER TABLE public.work_reopenings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_missing_work_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_reopenings, public.class_missing_work_rules FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Scoring from the key.
-- ---------------------------------------------------------------------------

-- The one option a piece of text names, by id or label.
CREATE FUNCTION becomuna_auth.option_named(p_options jsonb, p_text text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT CASE WHEN count(DISTINCT o->>'id') = 1 THEN min(o->>'id') END
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_options) = 'array' THEN p_options ELSE '[]'::jsonb END) o
   WHERE btrim(p_text) <> ''
     AND (o->>'id' = btrim(p_text) OR lower(btrim(o->>'label')) = lower(btrim(p_text)))
$$;

-- Full or no points for a choice or number answer. NULL when the key or the
-- answer cannot be read with certainty: a person scores those.
CREATE FUNCTION becomuna_auth.keyed_points(
  p_kind text, p_prompt jsonb, p_key jsonb, p_response jsonb, p_max numeric
) RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
DECLARE
  v_key text := btrim(p_key->>'answer'); v_value jsonb := p_response->'value';
  v_options jsonb := p_prompt->'options'; v_right text[]; v_given text[];
  v_number constant text := '^[+-]?([0-9]{1,30}([.][0-9]{0,30})?|[.][0-9]{1,30})$';
BEGIN
  IF v_key IS NULL OR v_key = '' OR v_value IS NULL THEN RETURN NULL; END IF;
  IF p_kind = 'numeric' THEN
    IF jsonb_typeof(v_value) NOT IN ('string', 'number') OR v_key !~ v_number
       OR btrim(p_response->>'value') !~ v_number THEN RETURN NULL; END IF;
    RETURN CASE WHEN v_key::numeric = btrim(p_response->>'value')::numeric THEN p_max ELSE 0 END;
  ELSIF p_kind = 'single_choice' THEN
    IF jsonb_typeof(v_value) <> 'string' THEN RETURN NULL; END IF;
    v_right := ARRAY[becomuna_auth.option_named(v_options, v_key)];
    v_given := ARRAY[becomuna_auth.option_named(v_options, p_response->>'value')];
  ELSIF p_kind = 'multiple_choice' THEN
    IF jsonb_typeof(v_value) <> 'array' THEN RETURN NULL; END IF;
    IF becomuna_auth.option_named(v_options, v_key) IS NOT NULL THEN
      v_right := ARRAY[becomuna_auth.option_named(v_options, v_key)];
    ELSE
      SELECT array_agg(DISTINCT becomuna_auth.option_named(v_options, part))
        INTO v_right FROM regexp_split_to_table(v_key, '[,;\n]') part WHERE btrim(part) <> '';
    END IF;
    SELECT array_agg(DISTINCT becomuna_auth.option_named(v_options, part))
      INTO v_given FROM jsonb_array_elements_text(v_value) part;
  ELSE
    RETURN NULL;
  END IF;
  IF v_right IS NULL OR v_given IS NULL OR array_position(v_right, NULL) IS NOT NULL
     OR array_position(v_given, NULL) IS NOT NULL THEN RETURN NULL; END IF;
  RETURN CASE WHEN v_right @> v_given AND v_given @> v_right THEN p_max ELSE 0 END;
END $$;

-- Scores every submitted answer that has a clear key and no score yet, in the
-- appointed scorer's name and through the ordinary scoring command. Running it
-- again scores only what is new. A score a person gave is never replaced.
CREATE FUNCTION becomuna_auth.score_keyed_responses(
  p_session uuid, p_digest text, p_scoring_assignment uuid
) RETURNS TABLE (scored integer, remaining integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row record; v_scored integer := 0; v_left integer := 0;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM assessment_scoring_assignments sa
     WHERE sa.id = p_scoring_assignment AND sa.scorer_id = becomuna_auth.actor()
       AND sa.revoked_at IS NULL AND sa.valid_from <= now()
       AND (sa.valid_to IS NULL OR sa.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'assessment scorer not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  FOR v_row IN
    SELECT r.id, becomuna_auth.keyed_points(i.kind, iv.prompt, k.scoring_key, r.response, ai.max_points) AS points
      FROM assessment_scoring_assignments sa
      JOIN assessment_attempts a ON a.administration_id = sa.administration_id
       AND a.state IN ('submitted', 'evaluated')
      JOIN assessment_attempt_items ai ON ai.attempt_id = a.id
      JOIN item_versions iv ON iv.id = ai.item_version_id
      JOIN assessment_items i ON i.id = iv.item_id
      LEFT JOIN item_secure_keys k ON k.item_version_id = iv.id
      JOIN LATERAL (
        SELECT x.id, x.response FROM assessment_responses x
         WHERE x.attempt_item_id = ai.id ORDER BY x.revision DESC LIMIT 1
      ) r ON true
     WHERE sa.id = p_scoring_assignment
       AND NOT EXISTS (SELECT 1 FROM assessment_item_scores s WHERE s.response_id = r.id)
     ORDER BY r.id
  LOOP
    IF v_row.points IS NULL THEN
      v_left := v_left + 1;
    ELSE
      PERFORM becomuna_auth.score_assessment_response(
        p_session, p_digest, p_scoring_assignment, v_row.id,
        md5('keyed-score:' || v_row.id::text)::uuid, 0, v_row.points);
      v_scored := v_scored + 1;
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_scored, v_left;
END $$;

-- As before, and the score each response has now, so a scorer sees what is left
-- and corrects the current score.
DROP FUNCTION becomuna_auth.assessment_scoring_responses(uuid, integer, uuid);
CREATE FUNCTION becomuna_auth.assessment_scoring_responses(
 p_scoring_assignment uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 response_id uuid,attempt_id uuid,attempt_item_id uuid,response_revision integer,
 response jsonb,item_version_id uuid,item_position integer,max_points numeric,
 prompt jsonb,scoring_key jsonb,score_revision integer,points numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.id,r.attempt_id,r.attempt_item_id,r.revision,r.response,ai.item_version_id,
        ai.position,ai.max_points,iv.prompt,k.scoring_key,
        COALESCE(score.revision,0),score.points
 FROM assessment_scoring_assignments sa
 JOIN assessment_attempts a ON a.administration_id=sa.administration_id
 JOIN assessment_attempt_items ai ON ai.attempt_id=a.id
 JOIN LATERAL(
   SELECT ar.* FROM assessment_responses ar
   WHERE ar.attempt_item_id=ai.id ORDER BY ar.revision DESC LIMIT 1
 ) r ON true
 JOIN item_versions iv ON iv.id=ai.item_version_id
 LEFT JOIN item_secure_keys k ON k.item_version_id=iv.id
 LEFT JOIN LATERAL(
   SELECT s.revision,s.points FROM assessment_item_scores s
   WHERE s.response_id=r.id ORDER BY s.revision DESC LIMIT 1
 ) score ON true
 WHERE sa.id=p_scoring_assignment AND sa.scorer_id=becomuna_auth.actor()
   AND sa.revoked_at IS NULL AND sa.valid_from<=now()
   AND (sa.valid_to IS NULL OR sa.valid_to>now()) AND a.state IN ('submitted','evaluated')
   AND (p_after IS NULL OR r.id>p_after)
   AND EXISTS(
     SELECT 1 FROM role_assignments ra
     WHERE ra.id=sa.role_assignment_id AND ra.person_id=sa.scorer_id
       AND ra.revoked_at IS NULL AND ra.valid_from<=now()
       AND (ra.valid_to IS NULL OR ra.valid_to>now())
       AND becomuna_auth.scope_matches(
         ra.scope_id,
         (SELECT d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
          WHERE c.id=a.class_id),
         (SELECT c.deployment_id FROM classes c WHERE c.id=a.class_id),
         a.class_id
       )
   )
 ORDER BY r.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_scoring_responses(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_scoring_responses(uuid,integer,uuid) TO becomuna_app;

-- As before, with the attempt a learner has started, so they can go on with it
-- after leaving the page. One whose attempts are used up is no longer offered.
DROP FUNCTION becomuna_auth.my_open_assessments(uuid);
CREATE FUNCTION becomuna_auth.my_open_assessments(p_class uuid)
RETURNS TABLE (
  administration_id uuid,
  title text,
  purpose text,
  opens_at timestamptz,
  closes_at timestamptz,
  access_grant_id uuid,
  class_enrollment_id uuid,
  attempt_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT administration.id, assessment.title, administration.purpose, administration.opens_at,
    administration.closes_at, access.id, enrollment.id, started.id
  FROM class_enrollments enrollment
  JOIN assessment_administrations administration ON administration.class_id = enrollment.class_id
  JOIN assessment_versions version ON version.id = administration.assessment_version_id
  JOIN assessments assessment ON assessment.id = version.assessment_id
  LEFT JOIN LATERAL (
    SELECT granted.id FROM assessment_access_grants granted
    WHERE granted.administration_id = administration.id
      AND granted.class_enrollment_id = enrollment.id AND granted.revoked_at IS NULL
      AND granted.valid_from <= now() AND granted.valid_to > now()
    ORDER BY granted.valid_to DESC LIMIT 1
  ) access ON administration.requires_access_grant
  LEFT JOIN LATERAL (
    SELECT attempt.id FROM assessment_attempts attempt
    WHERE attempt.administration_id = administration.id
      AND attempt.class_enrollment_id = enrollment.id AND attempt.state = 'started'
      AND attempt.access_grant_id IS NOT DISTINCT FROM access.id
    ORDER BY attempt.attempt_no DESC LIMIT 1
  ) started ON true
  WHERE enrollment.class_id = p_class AND enrollment.person_id = becomuna_auth.actor()
    AND enrollment.state = 'active' AND administration.state = 'open'
    AND administration.opens_at <= now()
    AND (administration.closes_at IS NULL OR administration.closes_at > now())
    AND version.state = 'published' AND administration.track_policy_id IS NULL
    AND administration.course_unit_id IS NULL
    AND (NOT administration.requires_access_grant OR access.id IS NOT NULL)
    AND (started.id IS NOT NULL OR NOT version.configuration ? 'max_attempts'
      OR (version.configuration->>'max_attempts')::integer > (
        SELECT count(*) FROM assessment_attempts attempt
        WHERE attempt.administration_id = administration.id
          AND attempt.class_enrollment_id = enrollment.id))
  ORDER BY administration.closes_at NULLS LAST, administration.id
  LIMIT 100
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_open_assessments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_open_assessments(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. Returning work, and accepting it late.
-- ---------------------------------------------------------------------------

-- The reopening a recipient can still use: not yet answered, not yet over.
CREATE FUNCTION becomuna_auth.open_reopening(p_recipient uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT latest.id FROM (
    SELECT o.* FROM work_reopenings o WHERE o.recipient_id = p_recipient
     ORDER BY o.created_at DESC, o.id LIMIT 1
  ) latest
   WHERE latest.submit_by > now() AND NOT EXISTS (
     SELECT 1 FROM submissions s JOIN submission_revisions r ON r.submission_id = s.id
      WHERE s.recipient_id = p_recipient AND r.submitted_at > latest.created_at)
$$;

CREATE FUNCTION becomuna_auth.reopen_assigned_work(
  p_session uuid, p_digest text, p_class uuid, p_evaluation uuid, p_reopening uuid,
  p_submission uuid, p_note text, p_submit_by timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid; v_evaluation evaluations%ROWTYPE; v_recipient uuid; v_assignment uuid;
  v_latest submissions%ROWTYPE; v_learner uuid; v_prior work_reopenings%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_grading_context(p_evaluation, v_actor);
  SELECT * INTO v_evaluation FROM evaluations WHERE id = p_evaluation;
  IF v_evaluation.class_id IS DISTINCT FROM p_class THEN
    RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO v_prior FROM work_reopenings WHERE id = p_reopening;
  IF FOUND THEN
    IF v_prior.reopened_by = v_actor AND v_prior.submission_id IS NOT DISTINCT FROM p_submission
       AND v_prior.note = btrim(p_note) AND v_prior.submit_by = p_submit_by THEN
      RETURN p_reopening;
    END IF;
    RAISE EXCEPTION 'reopening replay conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT r.id, a.id, ce.person_id INTO v_recipient, v_assignment, v_learner
    FROM gradebook_items i
    JOIN assignments a ON a.id = i.assignment_id AND a.state = 'published'
    JOIN assignment_revisions rev ON rev.assignment_id = a.id AND rev.published_at IS NOT NULL
    JOIN assignment_recipients r ON r.assignment_revision_id = rev.id
     AND r.class_enrollment_id = v_evaluation.class_enrollment_id
    JOIN class_enrollments ce ON ce.id = r.class_enrollment_id AND ce.state = 'active'
   WHERE i.id = v_evaluation.item_id
   ORDER BY rev.revision DESC LIMIT 1;
  IF v_recipient IS NULL THEN
    RAISE EXCEPTION 'work cannot be reopened' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM assignment_recipients WHERE id = v_recipient FOR UPDATE;
  SELECT s.* INTO v_latest FROM submissions s
    JOIN assignment_recipients r ON r.id = s.recipient_id
    JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
   WHERE rev.assignment_id = v_assignment AND r.class_enrollment_id = v_evaluation.class_enrollment_id
     AND s.state IN ('submitted', 'reviewed', 'returned')
   ORDER BY s.created_at DESC, s.attempt_no DESC LIMIT 1;
  IF v_latest.id IS DISTINCT FROM p_submission THEN
    RAISE EXCEPTION 'submission revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF p_submit_by IS NULL OR p_submit_by <= now() OR p_submit_by > now() + interval '1 year' THEN
    RAISE EXCEPTION 'choose a later time to submit by' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO work_reopenings(id, recipient_id, submission_id, reopened_by, note, submit_by)
  VALUES (p_reopening, v_recipient, p_submission, v_actor, btrim(p_note), p_submit_by);
  IF p_submission IS NOT NULL THEN
    UPDATE submissions SET state = 'returned' WHERE id = p_submission;
  END IF;
  INSERT INTO notifications(id, person_id, kind, payload, state)
  VALUES (md5('work-reopened:' || p_reopening::text)::uuid, v_learner, 'academic', jsonb_build_object(
    'source', 'work_reopened', 'assignmentId', v_assignment::text, 'classId', p_class::text,
    'returned', p_submission IS NOT NULL,
    'submitBy', to_char(p_submit_by AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), 'unread');
  RETURN p_reopening;
END $$;

-- As before, and work a teacher reopened is accepted after the due time.
-- An accepted submission is answered again on replay, whatever the time is.
CREATE OR REPLACE FUNCTION becomuna_auth.submit_assignment(p_session uuid,p_token_digest text,p_recipient uuid,p_submission uuid,p_revision uuid,p_response jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; recipient assignment_recipients%ROWTYPE; ce class_enrollments%ROWTYPE; ar assignment_revisions%ROWTYPE; a assignments%ROWTYPE; next_attempt integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 SELECT * INTO recipient FROM assignment_recipients WHERE id=p_recipient FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=recipient.class_enrollment_id;
 SELECT * INTO ar FROM assignment_revisions WHERE id=recipient.assignment_revision_id;
 SELECT * INTO a FROM assignments WHERE id=ar.assignment_id;
 IF ce.person_id=actor_id AND EXISTS(SELECT 1 FROM submissions s JOIN submission_revisions r ON r.submission_id=s.id
   WHERE s.id=p_submission AND s.recipient_id=p_recipient AND r.id=p_revision AND r.response=p_response) THEN RETURN p_submission; END IF;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR a.class_id IS DISTINCT FROM ce.class_id
    OR a.state<>'published' OR ar.published_at IS NULL OR ar.published_at>now()
    OR (ar.due_at IS NOT NULL AND ar.due_at<now()
        AND becomuna_auth.open_reopening(p_recipient) IS NULL) THEN
   RAISE EXCEPTION 'assignment submission not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT COALESCE(max(attempt_no),0)+1 INTO next_attempt FROM submissions WHERE recipient_id=p_recipient;
 INSERT INTO submissions(id,recipient_id,attempt_no,state) VALUES(p_submission,p_recipient,next_attempt,'submitted');
 INSERT INTO submission_revisions(id,submission_id,revision,response,submitted_at) VALUES(p_revision,p_submission,1,p_response,now());
 RETURN p_submission;
END $$;

-- A learner's own work on one assignment: each submission with its text, what
-- the teacher said when returning it, and whether another can be sent.
CREATE FUNCTION becomuna_auth.my_assignment_work(p_assignment uuid)
RETURNS TABLE (
  submission_id uuid, attempt_no integer, state text, submitted_at timestamptz, response jsonb,
  return_note text, returned_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, s.attempt_no, s.state, r.submitted_at, r.response, back.note, back.created_at
    FROM submissions s
    JOIN assignment_recipients ar ON ar.id = s.recipient_id
    JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id
    JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
    JOIN LATERAL (
      SELECT x.* FROM submission_revisions x WHERE x.submission_id = s.id ORDER BY x.revision DESC LIMIT 1
    ) r ON true
    LEFT JOIN LATERAL (
      SELECT o.note, o.created_at FROM work_reopenings o WHERE o.submission_id = s.id
       ORDER BY o.created_at DESC LIMIT 1
    ) back ON true
   WHERE rev.assignment_id = p_assignment AND ce.person_id = becomuna_auth.actor()
   ORDER BY r.submitted_at DESC NULLS LAST, s.attempt_no DESC LIMIT 50
$$;

-- The latest time and note a learner was given for one assignment.
CREATE FUNCTION becomuna_auth.my_assignment_reopening(p_assignment uuid)
RETURNS TABLE (note text, submit_by timestamptz, open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT o.note, o.submit_by, becomuna_auth.open_reopening(o.recipient_id) IS NOT DISTINCT FROM o.id
    FROM work_reopenings o
    JOIN assignment_recipients ar ON ar.id = o.recipient_id
    JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id
    JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
   WHERE rev.assignment_id = p_assignment AND ce.person_id = becomuna_auth.actor()
   ORDER BY o.created_at DESC LIMIT 1
$$;

-- ---------------------------------------------------------------------------
-- 3. Automatic missing work.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.set_missing_work_rule(
  p_session uuid, p_digest text, p_class uuid, p_active boolean, p_after_hours integer
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_learning_staff(p_session, p_digest, p_class);
  INSERT INTO class_missing_work_rules AS rule(class_id, set_by, since, after_hours, active)
  VALUES (p_class, v_actor, now(), p_after_hours, p_active)
  ON CONFLICT (class_id) DO UPDATE SET
    set_by = v_actor, after_hours = excluded.after_hours, active = excluded.active,
    since = CASE WHEN rule.active THEN rule.since ELSE now() END;
END $$;

CREATE FUNCTION becomuna_auth.missing_work_rule(p_class uuid)
RETURNS TABLE (active boolean, after_hours integer, since timestamptz, set_by_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(rule.active, false), COALESCE(rule.after_hours, 24), rule.since,
         p.given_name || ' ' || p.family_name
    FROM classes c
    LEFT JOIN class_missing_work_rules rule ON rule.class_id = c.id
    LEFT JOIN persons p ON p.id = rule.set_by
   WHERE c.id = p_class AND EXISTS (
     SELECT 1 FROM class_staff_assignments ca
      WHERE ca.class_id = c.id AND ca.person_id = becomuna_auth.actor()
        AND ca.role IN ('teacher', 'instructor', 'grader')
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now()))
$$;

-- Run by the reminder pass. Records work as missing in the name of the teacher
-- who chose the rule, only while they still teach the class, and only when the
-- gradebook has no entry for it. The release notifies the learner and family.
CREATE FUNCTION becomuna_auth.record_due_missing_work(p_limit integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row record; v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'Invalid missing work batch' USING ERRCODE='22023';
  END IF;
  FOR v_row IN
    SELECT e.id, e.class_enrollment_id, e.class_id, rule.set_by, ar.recipient_id
      FROM class_missing_work_rules rule
      JOIN classes c ON c.id = rule.class_id AND c.state = 'active'
      JOIN evaluations e ON e.class_id = rule.class_id AND e.administration_key = 'none'
      JOIN gradebook_items i ON i.id = e.item_id AND i.assignment_id IS NOT NULL
      JOIN assignments a ON a.id = i.assignment_id AND a.state = 'published'
      JOIN class_enrollments ce ON ce.id = e.class_enrollment_id AND ce.state = 'active'
      JOIN LATERAL (
        SELECT r.id AS recipient_id, rev.due_at FROM assignment_recipients r
          JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
         WHERE rev.assignment_id = i.assignment_id AND r.class_enrollment_id = ce.id
           AND rev.published_at IS NOT NULL
         ORDER BY rev.revision DESC LIMIT 1
      ) ar ON true
     WHERE rule.active AND ar.due_at > rule.since
       AND ar.due_at + make_interval(hours => rule.after_hours) < now()
       AND NOT EXISTS (SELECT 1 FROM evaluation_revisions v WHERE v.evaluation_id = e.id)
       AND NOT EXISTS (
         SELECT 1 FROM submissions s JOIN assignment_recipients r ON r.id = s.recipient_id
           JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
          WHERE rev.assignment_id = i.assignment_id AND r.class_enrollment_id = ce.id
            AND s.state IN ('submitted', 'reviewed', 'returned'))
       AND becomuna_auth.open_reopening(ar.recipient_id) IS NULL
       AND EXISTS (
         SELECT 1 FROM class_staff_assignments ca
          WHERE ca.class_id = c.id AND ca.person_id = rule.set_by
            AND ca.role IN ('teacher', 'instructor', 'grader')
            AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now()))
     ORDER BY e.id LIMIT p_limit
     FOR UPDATE OF e SKIP LOCKED
  LOOP
    -- A submission holds the recipient: wait for it, then look again.
    PERFORM 1 FROM assignment_recipients WHERE id = v_row.recipient_id FOR UPDATE;
    CONTINUE WHEN EXISTS (SELECT 1 FROM submissions s WHERE s.recipient_id = v_row.recipient_id
                            AND s.state IN ('submitted', 'reviewed', 'returned'))
               OR EXISTS (SELECT 1 FROM evaluation_revisions v WHERE v.evaluation_id = v_row.id);
    INSERT INTO evaluation_revisions(id, evaluation_id, class_enrollment_id, class_id,
      administration_key, revision, state, evaluator_id, recorded_at, disposition, released_at)
    VALUES (md5('missing-work-rule:' || v_row.id::text)::uuid, v_row.id, v_row.class_enrollment_id,
      v_row.class_id, 'none', 1, 'finalized', v_row.set_by, now(), 'missing', now());
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;

-- ---------------------------------------------------------------------------
-- 4. What a guardian sees assigned.
-- ---------------------------------------------------------------------------

-- A child's assignments in one class, for whoever may read the child's grades
-- there. It says whether work was submitted, never what was written.
CREATE FUNCTION becomuna_auth.learner_class_assignments(
  p_learner uuid, p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  assignment_id uuid, title text, instructions text, due_at timestamptz,
  status text, submitted_at timestamptz, submit_by timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT a.id, a.title, ar.instructions, ar.due_at,
         CASE WHEN work.state = 'returned' AND work.submitted_at < COALESCE(again.created_at, '-infinity') THEN 'returned'
              WHEN work.submitted_at IS NOT NULL THEN 'submitted'
              WHEN ar.due_at < now() AND again.id IS NULL THEN 'past_due'
              ELSE 'not_submitted' END,
         work.submitted_at, again.submit_by
    FROM class_enrollments ce
    JOIN assignments a ON a.class_id = ce.class_id AND a.state IN ('published', 'closed')
    JOIN LATERAL (
      SELECT r.id AS recipient_id, rev.instructions, rev.due_at
        FROM assignment_recipients r JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
       WHERE rev.assignment_id = a.id AND r.class_enrollment_id = ce.id AND rev.published_at <= now()
       ORDER BY rev.revision DESC LIMIT 1
    ) ar ON true
    LEFT JOIN LATERAL (
      SELECT s.state, sr.submitted_at
        FROM submissions s
        JOIN assignment_recipients r ON r.id = s.recipient_id AND r.class_enrollment_id = ce.id
        JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id AND rev.assignment_id = a.id
        JOIN submission_revisions sr ON sr.submission_id = s.id
       WHERE s.state IN ('submitted', 'reviewed', 'returned') AND sr.submitted_at IS NOT NULL
       ORDER BY sr.submitted_at DESC LIMIT 1
    ) work ON true
    LEFT JOIN work_reopenings again ON again.id = becomuna_auth.open_reopening(ar.recipient_id)
   WHERE ce.person_id = p_learner AND ce.class_id = p_class AND ce.state IN ('active', 'completed')
     AND (p_after IS NULL OR a.id > p_after)
     AND (becomuna_auth.effective_grant(ce.person_id, ce.operation_id, ce.deployment_id, ce.class_id, 'read_gradebook')
          OR becomuna_auth.can_guardian_read_gradebook(ce.person_id, ce.operation_id))
   ORDER BY a.id LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101)
$$;

-- ---------------------------------------------------------------------------
-- 5. The notice a learner gets when work is reopened.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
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
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      WHEN 'health.update.submitted' THEN 'action_required'
      WHEN 'health.visit.recorded' THEN 'action_required'
      WHEN 'support.referral.submitted' THEN 'action_required'
      WHEN 'custody.release.requested' THEN 'action_required'
      WHEN 'health.update.reviewed' THEN 'transactional'
      WHEN 'support.referral.answered' THEN 'transactional'
      WHEN 'custody.release.decided' THEN 'transactional'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed',
      'admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'Your teacher reopened an assignment'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='overdue' THEN 'Safety alert still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='unattended' THEN 'Safety alert not answered'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='overdue' THEN 'Safety report still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='unattended' THEN 'Safety report not taken up'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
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
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      WHEN 'health.update.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Health update still waiting'
        WHEN 'unattended' THEN 'Health update not reviewed'
        ELSE 'Health update to review' END
      WHEN 'health.update.reviewed' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Health update accepted'
        WHEN 'returned' THEN 'Health update returned' END
      WHEN 'health.visit.recorded' THEN 'Health visit recorded'
      WHEN 'support.referral.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Support referral still waiting'
        WHEN 'unattended' THEN 'Support referral not taken up'
        ELSE 'New support referral' END
      WHEN 'support.referral.answered' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Support referral accepted'
        WHEN 'declined' THEN 'Support referral declined'
        WHEN 'completed' THEN 'Support referral completed' END
      WHEN 'custody.release.requested' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Custody hold request still waiting'
        WHEN 'unattended' THEN 'Custody hold request not reviewed'
        ELSE 'Custody hold request to review' END
      WHEN 'custody.release.decided' THEN CASE p_payload->>'state'
        WHEN 'approved' THEN 'Custody hold lifted'
        WHEN 'declined' THEN 'Custody hold kept' END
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

REVOKE ALL ON FUNCTION becomuna_auth.option_named(jsonb, text) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.keyed_points(text, jsonb, jsonb, jsonb, numeric) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.open_reopening(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_due_missing_work(integer) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.score_keyed_responses(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.reopen_assigned_work(uuid, text, uuid, uuid, uuid, uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_assignment_work(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_assignment_reopening(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_missing_work_rule(uuid, text, uuid, boolean, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.missing_work_rule(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.learner_class_assignments(uuid, uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.score_keyed_responses(uuid, text, uuid),
  becomuna_auth.reopen_assigned_work(uuid, text, uuid, uuid, uuid, uuid, text, timestamptz),
  becomuna_auth.my_assignment_work(uuid),
  becomuna_auth.my_assignment_reopening(uuid),
  becomuna_auth.set_missing_work_rule(uuid, text, uuid, boolean, integer),
  becomuna_auth.missing_work_rule(uuid),
  becomuna_auth.learner_class_assignments(uuid, uuid, integer, uuid)
TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_due_missing_work(integer)
TO becomuna_communications_worker, becomuna_api_email;
