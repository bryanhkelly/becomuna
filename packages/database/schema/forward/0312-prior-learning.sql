-- 0312-prior-learning: learning done elsewhere, and a learner's own plan.
--
-- 1. A learner, whoever enrolls for them, or enrollment staff ask that a
--    program requirement count because of learning done elsewhere: a class
--    outside, or a class or recognition the learner already has in another
--    program or version of this organization. Enrollment staff decide with a
--    reason. A recognition belongs to the person and the requirement, so it is
--    still there when they leave and come back.
-- 2. The one evaluator (0288) counts a recognized requirement as met and says
--    'recognized', never 'completed'. It writes no class outcome, grade,
--    credit or academic record: those have their own rules. It stops counting
--    when it is ended or the completion it rests on is taken back.
-- 3. A learner's plan is a day for each requirement they still have. Progress
--    never reads it; staff progress says when the day has passed.
-- 4. Staff progress knows who has paused and when they come back. A waiver
--    stays with someone who leaves and enrolls again.
-- Adds three tables and functions; replaced functions keep their signatures.
-- deployment_program_progress stays for the API released before this. No
-- stored row changes.

CREATE TABLE public.requirement_recognitions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  requirement_id uuid NOT NULL REFERENCES public.learning_requirements(id),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  requested_by uuid NOT NULL REFERENCES public.persons(id),
  source_class_enrollment_id uuid REFERENCES public.class_enrollments(id),
  source_recognition_id uuid REFERENCES public.requirement_recognitions(id),
  learned text,
  learned_where text,
  finished_on date,
  state text NOT NULL DEFAULT 'requested',
  decided_by uuid REFERENCES public.persons(id),
  decided_at timestamptz,
  decision_reason text,
  evidence_seen boolean NOT NULL DEFAULT false,
  ended_by uuid REFERENCES public.persons(id),
  ended_at timestamptz,
  end_reason text,
  CONSTRAINT requirement_recognitions_state_check CHECK (state IN ('requested', 'recognized', 'declined', 'withdrawn', 'ended')),
  CONSTRAINT requirement_recognitions_source_check CHECK (num_nonnulls(source_class_enrollment_id, source_recognition_id) <= 1
    AND (num_nonnulls(source_class_enrollment_id, source_recognition_id) = 1 OR learned IS NOT NULL)),
  CONSTRAINT requirement_recognitions_decided_check CHECK (num_nonnulls(decided_by, decided_at, decision_reason) IN (0, 3)
    AND (state IN ('recognized', 'declined', 'ended')) = (decided_at IS NOT NULL)),
  CONSTRAINT requirement_recognitions_ended_check CHECK ((state IN ('withdrawn', 'ended')) = (ended_at IS NOT NULL)
    AND (state = 'ended') = (end_reason IS NOT NULL)),
  CONSTRAINT requirement_recognitions_text_check CHECK (char_length(learned) BETWEEN 1 AND 2000
    AND char_length(learned_where) BETWEEN 1 AND 200 AND char_length(decision_reason) BETWEEN 1 AND 2000
    AND char_length(end_reason) BETWEEN 1 AND 2000)
);
COMMENT ON TABLE public.requirement_recognitions IS 'A request to count learning done elsewhere toward a program requirement, and its decision';
CREATE UNIQUE INDEX requirement_recognitions_live ON public.requirement_recognitions (person_id, requirement_id, operation_id) WHERE (state IN ('requested', 'recognized'));
CREATE INDEX requirement_recognitions_queue ON public.requirement_recognitions (operation_id, created_at) WHERE (state = 'requested');
CREATE INDEX requirement_recognitions_person_idx ON public.requirement_recognitions (person_id, requirement_id);
CREATE INDEX requirement_recognitions_requirement_idx ON public.requirement_recognitions (requirement_id);
CREATE INDEX requirement_recognitions_enrollment_idx ON public.requirement_recognitions (enrollment_id);
CREATE INDEX requirement_recognitions_class_idx ON public.requirement_recognitions (source_class_enrollment_id);
CREATE INDEX requirement_recognitions_source_idx ON public.requirement_recognitions (source_recognition_id);
CREATE INDEX requirement_recognitions_requested_by_idx ON public.requirement_recognitions (requested_by);
CREATE INDEX requirement_recognitions_decided_by_idx ON public.requirement_recognitions (decided_by);
CREATE INDEX requirement_recognitions_ended_by_idx ON public.requirement_recognitions (ended_by);

CREATE TABLE public.requirement_recognition_files (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  recognition_id uuid NOT NULL REFERENCES public.requirement_recognitions(id),
  file_name text NOT NULL,
  scan_provider text,
  scan_reference text,
  scanned_at timestamptz,
  removed_at timestamptz,
  CONSTRAINT requirement_recognition_files_name_check CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 255),
  CONSTRAINT requirement_recognition_files_scan_check CHECK (num_nonnulls(scan_provider, scan_reference, scanned_at) IN (0, 3))
);
COMMENT ON TABLE public.requirement_recognition_files IS 'Evidence for learning done elsewhere, private to the learner, their family and enrollment staff';
CREATE INDEX requirement_recognition_files_recognition_idx ON public.requirement_recognition_files (recognition_id);

CREATE TABLE public.enrollment_plan_steps (
  assignment_id uuid PRIMARY KEY REFERENCES public.learner_requirement_assignments(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  planned_on date NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.persons(id)
);
COMMENT ON TABLE public.enrollment_plan_steps IS 'When a learner means to take a requirement they still have';
CREATE INDEX enrollment_plan_steps_updated_by_idx ON public.enrollment_plan_steps (updated_by);

ALTER TABLE public.requirement_recognitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requirement_recognition_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollment_plan_steps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.requirement_recognitions, public.requirement_recognition_files, public.enrollment_plan_steps FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Who may see and act
-- ---------------------------------------------------------------------------

-- One enrollment, as enrollment_pathway (0288): for the learner, whoever
-- enrolls for them, and enrollment staff.
CREATE FUNCTION becomuna_auth.recognition_access(p_enrollment uuid)
RETURNS TABLE (enrollment_id uuid, person_id uuid, deployment_id uuid, offering_version_id uuid, operation_id uuid,
  organization_id uuid, is_current boolean, represents boolean, staff boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT * FROM (
    SELECT en.id, en.person_id, dep.id, dep.offering_version_id, op.id, op.operator_id, en.state IN ('pending', 'active'),
      becomuna_auth.actor_is_self_or_enrollment_guardian(en.person_id) AS represents,
      becomuna_auth.actor_covers(scope.id, 'write_enrollment') AS staff
    FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
    JOIN operations op ON op.id = dep.operation_id AND op.status = 'active'
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = op.id
    WHERE en.id = p_enrollment AND becomuna_auth.actor() IS NOT NULL
  ) found WHERE found.represents OR found.staff
$$;

-- The actor of a command on one enrollment. Staff act in the workplace they
-- have open, as every enrollment command asks.
CREATE FUNCTION becomuna_auth.require_recognition_actor(p_session uuid, p_digest text, p_enrollment uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); acc record;
BEGIN
  SELECT * INTO acc FROM becomuna_auth.recognition_access(p_enrollment);
  IF NOT FOUND THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  IF NOT acc.represents THEN
    PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, acc.operation_id, acc.deployment_id, NULL, 'write_enrollment');
  END IF;
  RETURN v_actor;
END $$;

-- What a recognition rests on is still there: the class is still completed,
-- or the earlier recognition still counts.
CREATE FUNCTION becomuna_auth.recognition_stands(p_class_enrollment uuid, p_recognition uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN p_class_enrollment IS NOT NULL THEN EXISTS (SELECT 1 FROM class_outcomes o JOIN class_enrollments ce ON ce.id = o.class_enrollment_id
      WHERE ce.id = p_class_enrollment AND ce.state = 'completed' AND o.kind = 'completion' AND o.is_current)
    WHEN p_recognition IS NOT NULL THEN EXISTS (SELECT 1 FROM requirement_recognitions g WHERE g.id = p_recognition AND g.state = 'recognized')
    ELSE true END
$$;

-- What this person already finished elsewhere in the organization that is the
-- same course as a requirement they still have: a completed class of another
-- program or another version, or learning recognized before. Staff are offered
-- only what they enroll for; the learner and their family see all of it.
CREATE FUNCTION becomuna_auth.recognition_sources(p_enrollment uuid)
RETURNS TABLE (requirement_id uuid, class_enrollment_id uuid, recognition_id uuid, title text, program text, finished_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH acc AS MATERIALIZED (SELECT * FROM becomuna_auth.recognition_access(p_enrollment) a WHERE a.is_current),
  mine AS MATERIALIZED (
    SELECT dep.id AS deployment_id, dep.name, dep.operation_id FROM acc
    JOIN operations op ON op.operator_id = acc.organization_id JOIN deployments dep ON dep.operation_id = op.id
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = op.id
    WHERE acc.represents OR becomuna_auth.actor_covers(scope.id, 'write_enrollment')
  ), wanted AS MATERIALIZED (
    SELECT r.id, cv.course_id, r.competency_version_id FROM becomuna_auth.program_pathway_items(ARRAY(SELECT acc.enrollment_id FROM acc)) i
    JOIN learning_requirements r ON r.id = i.requirement_id
    LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id WHERE NOT i.met
  )
  SELECT w.id, ce.id, NULL::uuid, c.title, mine.name, (o.decided_at AT TIME ZONE becomuna_auth.school_office_timezone(mine.operation_id))::date
  FROM acc JOIN class_enrollments ce ON ce.person_id = acc.person_id AND ce.state = 'completed'
  JOIN mine ON mine.deployment_id = ce.deployment_id JOIN classes c ON c.id = ce.class_id
  JOIN class_outcomes o ON o.class_enrollment_id = ce.id AND o.kind = 'completion' AND o.is_current
  JOIN LATERAL (SELECT cv.course_id FROM class_curriculum_adoptions cca JOIN course_adoptions ca ON ca.id = cca.adoption_id
    JOIN course_versions cv ON cv.id = ca.course_version_id
    WHERE cca.class_id = ce.class_id AND cca.valid_from <= o.decided_at AND (cca.valid_to IS NULL OR cca.valid_to > o.decided_at)
    ORDER BY cca.valid_from DESC, cca.id DESC LIMIT 1) taught ON true
  JOIN wanted w ON w.course_id = taught.course_id
  UNION ALL
  SELECT w.id, NULL, g.id, coalesce(nullif(btrim(r.rule->>'title'), ''), cv.title, 'Program requirement'), place.name,
    (g.decided_at AT TIME ZONE becomuna_auth.school_office_timezone(g.operation_id))::date
  FROM acc JOIN requirement_recognitions g ON g.person_id = acc.person_id AND g.state = 'recognized'
    AND g.source_class_enrollment_id IS NULL AND g.source_recognition_id IS NULL
  JOIN enrollments asked ON asked.id = g.enrollment_id JOIN mine place ON place.deployment_id = asked.deployment_id
  JOIN learning_requirements r ON r.id = g.requirement_id LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id
  JOIN wanted w ON w.course_id = cv.course_id OR w.competency_version_id = r.competency_version_id
$$;

-- ---------------------------------------------------------------------------
-- 2. Asking, deciding and ending
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.request_requirement_recognition(
  p_session uuid, p_digest text, p_recognition uuid, p_enrollment uuid, p_requirement uuid,
  p_class_enrollment uuid, p_prior uuid, p_learned text, p_where text, p_finished_on date
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_recognition_actor(p_session, p_digest, p_enrollment); acc record;
  saved requirement_recognitions%ROWTYPE; v_learned text := nullif(btrim(p_learned), ''); v_where text := nullif(btrim(p_where), '');
BEGIN
  SELECT * INTO acc FROM becomuna_auth.recognition_access(p_enrollment);
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/recognition/' || acc.person_id::text, 0));
  SELECT * INTO saved FROM requirement_recognitions g WHERE g.id = p_recognition;
  IF FOUND THEN
    IF (saved.enrollment_id, saved.requirement_id, saved.source_class_enrollment_id, saved.source_recognition_id, saved.learned, saved.learned_where, saved.finished_on)
       IS DISTINCT FROM (p_enrollment, p_requirement, p_class_enrollment, p_prior, v_learned, v_where, p_finished_on) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN saved.id;
  END IF;
  IF NOT acc.is_current THEN RAISE EXCEPTION 'enrollment is not current' USING ERRCODE='check_violation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.program_pathway_items(ARRAY[p_enrollment]) i WHERE i.requirement_id = p_requirement AND NOT i.met) THEN
    RAISE EXCEPTION 'requirement is not open' USING ERRCODE='check_violation';
  END IF;
  IF num_nonnulls(p_class_enrollment, p_prior) = 0 THEN
    IF v_learned IS NULL OR v_where IS NULL OR char_length(v_learned) > 2000 OR char_length(v_where) > 200
       OR p_finished_on < DATE '1900-01-01' OR p_finished_on > (now() AT TIME ZONE becomuna_auth.school_office_timezone(acc.operation_id))::date THEN
      RAISE EXCEPTION 'earlier learning is not described' USING ERRCODE='check_violation';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM becomuna_auth.recognition_sources(p_enrollment) s WHERE s.requirement_id = p_requirement
      AND s.class_enrollment_id IS NOT DISTINCT FROM p_class_enrollment AND s.recognition_id IS NOT DISTINCT FROM p_prior) THEN
    RAISE EXCEPTION 'earlier learning is unavailable' USING ERRCODE='check_violation';
  END IF;
  -- One whose class was taken back no longer counts and makes room.
  UPDATE requirement_recognitions g SET state = 'ended', ended_at = clock_timestamp(), ended_by = v_actor,
      end_reason = 'What it was based on no longer counts.'
    WHERE g.person_id = acc.person_id AND g.requirement_id = p_requirement AND g.operation_id = acc.operation_id AND g.state = 'recognized'
      AND NOT becomuna_auth.recognition_stands(g.source_class_enrollment_id, g.source_recognition_id);
  IF EXISTS (SELECT 1 FROM requirement_recognitions g WHERE g.person_id = acc.person_id AND g.requirement_id = p_requirement
      AND g.operation_id = acc.operation_id AND g.state = 'requested') THEN
    RAISE EXCEPTION 'earlier learning is already being looked at' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO requirement_recognitions(id, person_id, requirement_id, operation_id, enrollment_id, requested_by,
    source_class_enrollment_id, source_recognition_id, learned, learned_where, finished_on)
  VALUES (p_recognition, acc.person_id, p_requirement, acc.operation_id, p_enrollment, v_actor,
    p_class_enrollment, p_prior, v_learned, v_where, p_finished_on);
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'requirement_recognition.requested', 'requirement_recognition', p_recognition,
    jsonb_build_object('enrollmentId', p_enrollment, 'requirementId', p_requirement));
  RETURN p_recognition;
END $$;

-- Enrollment staff decide, never about themselves or their own family. To
-- count, it needs something to rest on: a file, a completed class or earlier
-- recognition here, or a paper staff say they saw. The learner reads the reason.
CREATE FUNCTION becomuna_auth.decide_requirement_recognition(
  p_session uuid, p_digest text, p_recognition uuid, p_recognize boolean, p_reason text, p_evidence_seen boolean
) RETURNS TABLE (recognition_id uuid, state text) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; g requirement_recognitions%ROWTYPE; v_deployment uuid; v_enrollment uuid; v_reason text := btrim(p_reason);
  v_state text := CASE WHEN p_recognize THEN 'recognized' ELSE 'declined' END;
BEGIN
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition;
  SELECT e.deployment_id INTO v_deployment FROM enrollments e WHERE e.id = g.enrollment_id;
  IF v_deployment IS NULL THEN RAISE EXCEPTION 'recognition access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, g.operation_id, v_deployment, NULL, 'write_enrollment');
  IF becomuna_auth.actor_is_self_or_enrollment_guardian(g.person_id) THEN
    RAISE EXCEPTION 'someone else decides about this learner' USING ERRCODE='check_violation';
  END IF;
  IF p_recognize IS NULL OR coalesce(char_length(v_reason), 0) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'recognition decision is not valid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/recognition/' || g.person_id::text, 0));
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition FOR UPDATE;
  IF g.state <> 'requested' THEN
    IF g.state = v_state AND g.decided_by = v_actor AND g.decision_reason = v_reason THEN
      RETURN QUERY SELECT g.id, g.state;
      RETURN;
    END IF;
    RAISE EXCEPTION 'recognition was already decided' USING ERRCODE='serialization_failure';
  END IF;
  v_enrollment := g.enrollment_id;
  IF p_recognize THEN
    -- Someone who left and came back since asking is counted where they are now.
    SELECT e.id INTO v_enrollment FROM enrollments e JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = g.operation_id
      JOIN learner_requirement_assignments a ON a.enrollment_id = e.id AND a.requirement_id = g.requirement_id AND a.state NOT IN ('cancelled', 'expired')
      WHERE e.person_id = g.person_id AND e.state IN ('pending', 'active') ORDER BY (e.id = g.enrollment_id) DESC, e.starts_at DESC, e.id LIMIT 1;
    IF v_enrollment IS NULL THEN RAISE EXCEPTION 'enrollment is not current' USING ERRCODE='check_violation'; END IF;
    IF EXISTS (SELECT 1 FROM becomuna_auth.program_pathway_items(ARRAY[v_enrollment]) i WHERE i.requirement_id = g.requirement_id AND i.met) THEN
      RAISE EXCEPTION 'requirement is not open' USING ERRCODE='check_violation';
    END IF;
    IF NOT becomuna_auth.recognition_stands(g.source_class_enrollment_id, g.source_recognition_id) THEN
      RAISE EXCEPTION 'earlier learning is unavailable' USING ERRCODE='check_violation';
    END IF;
    IF num_nonnulls(g.source_class_enrollment_id, g.source_recognition_id) = 0 AND p_evidence_seen IS NOT TRUE AND NOT EXISTS (
        SELECT 1 FROM requirement_recognition_files f WHERE f.recognition_id = g.id AND f.scanned_at IS NOT NULL AND f.removed_at IS NULL) THEN
      RAISE EXCEPTION 'recognition needs evidence' USING ERRCODE='check_violation';
    END IF;
  END IF;
  UPDATE requirement_recognitions x SET state = v_state, enrollment_id = v_enrollment, decided_by = v_actor, decided_at = clock_timestamp(),
    decision_reason = v_reason, evidence_seen = coalesce(p_evidence_seen, false) WHERE x.id = g.id;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'requirement_recognition.' || v_state, 'requirement_recognition', g.id,
    jsonb_build_object('enrollmentId', v_enrollment, 'requirementId', g.requirement_id));
  RETURN QUERY SELECT g.id, v_state;
END $$;

-- Whether a certificate the learner holds was earned with this recognition, or
-- with one that rests on it.
CREATE FUNCTION becomuna_auth.recognition_award_active(p_recognition uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM requirement_recognitions g
    JOIN learner_requirement_assignments a ON a.requirement_id = g.requirement_id AND a.state = 'assigned'
    JOIN enrollments e ON e.id = a.enrollment_id AND e.person_id = g.person_id
    JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = g.operation_id
    JOIN credential_issuances i ON i.award_enrollment_id = e.id AND i.revoked_at IS NULL
    WHERE (g.id = p_recognition OR g.source_recognition_id = p_recognition) AND g.state = 'recognized'
      AND becomuna_auth.award_follows_pathway(i.credential_version_id)
      AND NOT EXISTS (SELECT 1 FROM credential_issuances n WHERE n.supersedes_id = i.id))
$$;

-- The one who asked takes a request back; staff end a recognition made by
-- mistake, with a reason. A certificate earned with it is withdrawn first.
CREATE FUNCTION becomuna_auth.end_requirement_recognition(p_session uuid, p_digest text, p_recognition uuid, p_reason text)
RETURNS TABLE (recognition_id uuid, state text) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; g requirement_recognitions%ROWTYPE; acc record; v_reason text := nullif(btrim(p_reason), '');
BEGIN
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition;
  v_actor := becomuna_auth.require_recognition_actor(p_session, p_digest, g.enrollment_id);
  SELECT * INTO acc FROM becomuna_auth.recognition_access(g.enrollment_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/recognition/' || g.person_id::text, 0));
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition FOR UPDATE;
  IF g.state = 'requested' THEN
    UPDATE requirement_recognitions x SET state = 'withdrawn', ended_at = clock_timestamp(), ended_by = v_actor WHERE x.id = g.id RETURNING x.* INTO g;
  ELSIF g.state = 'recognized' THEN
    IF acc.represents THEN RAISE EXCEPTION 'someone else decides about this learner' USING ERRCODE='check_violation'; END IF;
    IF v_reason IS NULL OR char_length(v_reason) > 2000 THEN
      RAISE EXCEPTION 'recognition decision is not valid' USING ERRCODE='check_violation';
    END IF;
    IF becomuna_auth.recognition_award_active(g.id) THEN
      RAISE EXCEPTION 'completion award must be revoked first' USING ERRCODE='check_violation';
    END IF;
    UPDATE requirement_recognitions x SET state = 'ended', ended_at = clock_timestamp(), ended_by = v_actor, end_reason = v_reason
      WHERE x.id = g.id RETURNING x.* INTO g;
  ELSIF g.state = 'declined' THEN
    RAISE EXCEPTION 'recognition was already decided' USING ERRCODE='serialization_failure';
  ELSE
    RETURN QUERY SELECT g.id, g.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'requirement_recognition.' || g.state, 'requirement_recognition', g.id, '{}'::jsonb);
  RETURN QUERY SELECT g.id, g.state;
END $$;

-- Everything asked about one enrollment's requirements, newest first, and what
-- could be brought over. The names of staff are for staff.
CREATE FUNCTION becomuna_auth.enrollment_recognitions(p_enrollment uuid)
RETURNS TABLE (may_ask boolean, may_decide boolean, items jsonb, choices jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH acc AS MATERIALIZED (SELECT a.*, becomuna_auth.school_office_timezone(a.operation_id) AS tz FROM becomuna_auth.recognition_access(p_enrollment) a)
  SELECT acc.is_current, acc.staff AND NOT acc.represents,
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'recognitionId', g.id, 'requirementId', g.requirement_id,
      'title', coalesce(nullif(btrim(r.rule->>'title'), ''), cv.title, 'Program requirement'),
      'state', CASE WHEN g.state = 'recognized' AND NOT becomuna_auth.recognition_stands(g.source_class_enrollment_id, g.source_recognition_id) THEN 'ended' ELSE g.state END,
      'source', CASE WHEN g.source_class_enrollment_id IS NOT NULL THEN 'class' WHEN g.source_recognition_id IS NOT NULL THEN 'recognition' ELSE 'elsewhere' END,
      'learned', g.learned, 'where', CASE WHEN g.source_class_enrollment_id IS NOT NULL THEN taken.title || ', ' || taken.program
        WHEN g.source_recognition_id IS NOT NULL THEN earlier.program ELSE g.learned_where END,
      'finishedOn', coalesce(g.finished_on, taken.finished_on),
      'askedOn', (g.created_at AT TIME ZONE acc.tz)::date, 'decidedOn', (g.decided_at AT TIME ZONE acc.tz)::date,
      'reason', g.decision_reason, 'evidenceSeen', g.evidence_seen,
      'decidedBy', CASE WHEN acc.staff THEN becomuna_auth.private_message_name(acc.organization_id, g.decided_by) END,
      'endedOn', (g.ended_at AT TIME ZONE acc.tz)::date, 'endReason', g.end_reason,
      'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('fileId', f.upload_id, 'name', f.file_name, 'contentType', u.content_type, 'size', u.byte_size,
          'removable', g.state = 'requested' AND (acc.represents OR u.actor_id = becomuna_auth.actor())) ORDER BY f.scanned_at, f.upload_id), '[]'::jsonb)
        FROM requirement_recognition_files f JOIN file_upload_intents u ON u.id = f.upload_id
        WHERE f.recognition_id = g.id AND f.scanned_at IS NOT NULL AND f.removed_at IS NULL)
      ) ORDER BY (g.state = 'requested') DESC, g.created_at DESC, g.id), '[]'::jsonb)
    FROM requirement_recognitions g JOIN learning_requirements r ON r.id = g.requirement_id AND r.offering_version_id = acc.offering_version_id
    LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id
    LEFT JOIN LATERAL (SELECT c.title, d.name AS program, (ce.ends_at AT TIME ZONE acc.tz)::date AS finished_on FROM class_enrollments ce
      JOIN classes c ON c.id = ce.class_id JOIN deployments d ON d.id = ce.deployment_id WHERE ce.id = g.source_class_enrollment_id) taken ON true
    LEFT JOIN LATERAL (SELECT d.name AS program FROM requirement_recognitions x JOIN enrollments e ON e.id = x.enrollment_id
      JOIN deployments d ON d.id = e.deployment_id WHERE x.id = g.source_recognition_id) earlier ON true
    WHERE g.person_id = acc.person_id AND g.operation_id = acc.operation_id),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('requirementId', s.requirement_id, 'classEnrollmentId', s.class_enrollment_id,
      'recognitionId', s.recognition_id, 'title', s.title, 'program', s.program, 'finishedOn', s.finished_on)
      ORDER BY s.finished_on DESC, s.title, s.class_enrollment_id, s.recognition_id), '[]'::jsonb) FROM becomuna_auth.recognition_sources(p_enrollment) s)
  FROM acc
$$;

-- What waits for a decision in one operation, the longest wait first.
CREATE FUNCTION becomuna_auth.list_recognition_requests(p_operation uuid, p_limit integer, p_after uuid)
RETURNS TABLE (recognition_id uuid, enrollment_id uuid, person_id uuid, person_name text, deployment_id uuid, deployment_name text,
  title text, source text, files integer, asked_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid := (SELECT operator_id FROM operations WHERE id = p_operation);
BEGIN
  PERFORM becomuna_auth.require_exit_reader(p_operation);
  RETURN QUERY
  SELECT g.id, e.id, g.person_id, becomuna_auth.private_message_name(v_organization, g.person_id), d.id, d.name,
    coalesce(nullif(btrim(r.rule->>'title'), ''), cv.title, 'Program requirement'),
    CASE WHEN g.source_class_enrollment_id IS NOT NULL THEN 'class' WHEN g.source_recognition_id IS NOT NULL THEN 'recognition' ELSE 'elsewhere' END,
    (SELECT count(*)::integer FROM requirement_recognition_files f WHERE f.recognition_id = g.id AND f.scanned_at IS NOT NULL AND f.removed_at IS NULL),
    g.created_at
  FROM requirement_recognitions g
  JOIN learning_requirements r ON r.id = g.requirement_id LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id
  -- Where the person is now. Someone who left asks for nothing.
  JOIN LATERAL (SELECT en.id, en.deployment_id FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id AND dep.operation_id = p_operation
      AND dep.offering_version_id = r.offering_version_id
    WHERE en.person_id = g.person_id AND en.state IN ('pending', 'active') ORDER BY (en.id = g.enrollment_id) DESC, en.starts_at DESC, en.id LIMIT 1) e ON true
  JOIN deployments d ON d.id = e.deployment_id
  WHERE g.operation_id = p_operation AND g.state = 'requested'
    AND (p_after IS NULL OR (g.created_at, g.id) > (SELECT x.created_at, x.id FROM requirement_recognitions x WHERE x.id = p_after))
  ORDER BY g.created_at, g.id LIMIT least(greatest(coalesce(p_limit, 50), 1), 101);
END $$;

-- ---------------------------------------------------------------------------
-- 3. Evidence, stored as an application's documents are (0226)
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.reserve_recognition_file(
  p_session uuid, p_digest text, p_recognition uuid, p_upload uuid, p_file_name text, p_type text, p_size integer, p_sha text
) RETURNS SETOF public.file_upload_intents LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; g requirement_recognitions%ROWTYPE; acc record; v_name text := btrim(p_file_name);
  intent file_upload_intents%ROWTYPE; binding requirement_recognition_files%ROWTYPE;
BEGIN
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition FOR UPDATE;
  v_actor := becomuna_auth.require_recognition_actor(p_session, p_digest, g.enrollment_id);
  SELECT * INTO acc FROM becomuna_auth.recognition_access(g.enrollment_id);
  IF g.state <> 'requested' THEN RAISE EXCEPTION 'recognition is no longer open' USING ERRCODE='check_violation'; END IF;
  IF p_upload IS NULL OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 255 OR v_name ~ '[/\\[:cntrl:]]'
     OR p_type IS NULL OR p_type NOT IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
     OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 26214400 OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'recognition file is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id = p_upload FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO binding FROM requirement_recognition_files x WHERE x.upload_id = p_upload;
    IF NOT FOUND OR binding.recognition_id <> p_recognition OR binding.file_name <> v_name OR intent.actor_id <> v_actor
       OR intent.content_type <> p_type OR intent.byte_size <> p_size OR intent.sha256 <> p_sha THEN
      RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN NEXT intent;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM requirement_recognition_files x JOIN file_upload_intents u ON u.id = x.upload_id
      WHERE x.recognition_id = p_recognition AND x.removed_at IS NULL
        AND (x.scanned_at IS NOT NULL OR (u.state = 'pending' AND u.expires_at > now()))) >= 10 THEN
    RAISE EXCEPTION 'too many recognition files' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO file_upload_intents(id, organization_id, operation_id, actor_id, content_type, byte_size, sha256, expires_at)
  VALUES (p_upload, acc.organization_id, acc.operation_id, v_actor, p_type, p_size, p_sha, clock_timestamp() + interval '15 minutes')
  RETURNING * INTO intent;
  INSERT INTO requirement_recognition_files(upload_id, recognition_id, file_name) VALUES (p_upload, p_recognition, v_name);
  RETURN NEXT intent;
END $$;

-- One stored file, for the person finishing its upload or opening it.
CREATE FUNCTION becomuna_auth.read_recognition_file(p_recognition uuid, p_upload uuid)
RETURNS TABLE (upload_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text,
  state text, expires_at timestamptz, file_name text, scanned_at timestamptz, uploaded_by_actor boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT u.id, u.organization_id, u.content_type, u.byte_size, u.sha256, u.state, u.expires_at, x.file_name, x.scanned_at, u.actor_id = becomuna_auth.actor()
  FROM requirement_recognitions g CROSS JOIN LATERAL becomuna_auth.recognition_access(g.enrollment_id) acc
  JOIN requirement_recognition_files x ON x.recognition_id = g.id AND x.removed_at IS NULL
  JOIN file_upload_intents u ON u.id = x.upload_id
  WHERE g.id = p_recognition AND x.upload_id = p_upload AND (x.scanned_at IS NOT NULL OR u.actor_id = becomuna_auth.actor())
$$;

CREATE FUNCTION becomuna_auth.finish_recognition_file(
  p_session uuid, p_digest text, p_recognition uuid, p_upload uuid, p_provider text, p_reference text, p_sha text
) RETURNS TABLE (upload_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; g requirement_recognitions%ROWTYPE; binding requirement_recognition_files%ROWTYPE;
  intent file_upload_intents%ROWTYPE; stamp timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition FOR UPDATE;
  v_actor := becomuna_auth.require_recognition_actor(p_session, p_digest, g.enrollment_id);
  SELECT x.* INTO binding FROM requirement_recognition_files x
    WHERE x.upload_id = p_upload AND x.recognition_id = p_recognition AND x.removed_at IS NULL FOR UPDATE;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id = p_upload FOR UPDATE;
  IF binding.upload_id IS NULL OR intent.actor_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'recognition file unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF binding.scanned_at IS NULL THEN
    IF g.state <> 'requested' THEN RAISE EXCEPTION 'recognition is no longer open' USING ERRCODE='check_violation'; END IF;
    IF NOT (intent.state = 'verified' OR (intent.state = 'pending' AND intent.expires_at > stamp)) OR p_sha IS DISTINCT FROM intent.sha256
       OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
       OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
      RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE='check_violation';
    END IF;
    UPDATE file_upload_intents u SET state = 'verified', verified_at = stamp WHERE u.id = p_upload AND u.state = 'pending';
    UPDATE requirement_recognition_files x SET scan_provider = p_provider, scan_reference = p_reference, scanned_at = stamp WHERE x.upload_id = p_upload;
  END IF;
  RETURN QUERY SELECT p_upload;
END $$;

-- While it waits for a decision, whoever added a file or acts for the learner
-- takes it away. What a decision rested on stays.
CREATE FUNCTION becomuna_auth.remove_recognition_file(p_session uuid, p_digest text, p_recognition uuid, p_upload uuid)
RETURNS TABLE (upload_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; g requirement_recognitions%ROWTYPE; acc record;
BEGIN
  SELECT * INTO g FROM requirement_recognitions x WHERE x.id = p_recognition FOR UPDATE;
  v_actor := becomuna_auth.require_recognition_actor(p_session, p_digest, g.enrollment_id);
  SELECT * INTO acc FROM becomuna_auth.recognition_access(g.enrollment_id);
  IF NOT EXISTS (SELECT 1 FROM requirement_recognition_files x JOIN file_upload_intents u ON u.id = x.upload_id
      WHERE x.upload_id = p_upload AND x.recognition_id = p_recognition AND (acc.represents OR u.actor_id = v_actor)) THEN
    RAISE EXCEPTION 'recognition file unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF g.state <> 'requested' THEN RAISE EXCEPTION 'recognition is no longer open' USING ERRCODE='check_violation'; END IF;
  UPDATE requirement_recognition_files x SET removed_at = clock_timestamp() WHERE x.upload_id = p_upload AND x.removed_at IS NULL;
  RETURN QUERY SELECT p_upload;
END $$;

-- As 0226, and evidence of earlier learning stays private too.
CREATE OR REPLACE FUNCTION becomuna_auth.guard_application_document_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.activated_asset_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.application_documents x WHERE x.upload_id = NEW.id
    UNION ALL SELECT 1 FROM public.requirement_recognition_files x WHERE x.upload_id = NEW.id) THEN
    RAISE EXCEPTION 'application document cannot become a shared asset' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 4. The one evaluator, and what follows from it
-- ---------------------------------------------------------------------------

-- As 0288. Learning recognized for this person and requirement is met too. A
-- class completed here says more, so it is told first.
CREATE OR REPLACE FUNCTION becomuna_auth.program_pathway_items(p_enrollments uuid[])
RETURNS TABLE (
  enrollment_id uuid, assignment_id uuid, requirement_id uuid, section_id uuid, item_order bigint,
  title text, description text, state text, met boolean, status text, waiting_for text[], late boolean,
  class_id uuid, class_title text, class_starts_on date, class_ends_on date, registration_open boolean,
  due_on date, completed_on date
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH scope AS MATERIALIZED (
    SELECT en.id, en.person_id, dep.operation_id, en.deployment_id, z.tz, (now() AT TIME ZONE z.tz)::date AS today
    FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
    CROSS JOIN LATERAL (SELECT becomuna_auth.school_office_timezone(dep.operation_id) AS tz) z
    WHERE en.id = ANY(p_enrollments)
  ), teaches AS MATERIALIZED (
    SELECT t.*, EXISTS (SELECT 1 FROM registration_windows w WHERE w.class_id = t.class_id AND w.state = 'open'
        AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now()))
      AND t.state = 'active' AND (t.ends_at IS NULL OR t.ends_at > now()) AS is_open
    FROM becomuna_auth.program_class_courses(ARRAY(SELECT DISTINCT deployment_id FROM scope)) t
  ), item AS MATERIALIZED (
    SELECT s.id AS enrollment_id, s.tz, s.today, a.id AS assignment_id, r.id AS requirement_id, a.state, a.due_at,
      pl.section_id, sec.choose_count,
      row_number() OVER (PARTITION BY s.id ORDER BY sec.position NULLS FIRST, sec.created_at, sec.id,
        pl.position NULLS FIRST, r.created_at, r.id) AS item_order,
      coalesce(nullif(btrim(r.rule->>'title'), ''), cv.title, 'Program requirement') AS title,
      nullif(btrim(r.rule->>'description'), '') AS description,
      a.state = 'waived' AS waived,
      a.state = 'waived' OR (a.state = 'satisfied' AND proof.decided_at IS NOT NULL) OR known.id IS NOT NULL AS met,
      known.id IS NOT NULL AND a.state <> 'waived' AND (a.state <> 'satisfied' OR proof.decided_at IS NULL) AS recognized,
      proof.decided_at, proof.class_id AS proof_class_id, proof.title AS proof_title,
      doing.class_id AS doing_id, doing.title AS doing_title, doing.starts_at AS doing_starts, doing.ends_at AS doing_ends,
      offered.class_id AS offered_id, offered.title AS offered_title, offered.starts_at AS offered_starts, offered.ends_at AS offered_ends
    FROM scope s
    JOIN learner_requirement_assignments a ON a.enrollment_id = s.id AND a.state NOT IN ('cancelled', 'expired')
    JOIN learning_requirements r ON r.id = a.requirement_id
    LEFT JOIN course_versions cv ON cv.id = r.required_course_version_id
    LEFT JOIN learning_requirement_placements pl ON pl.requirement_id = r.id
    LEFT JOIN learning_requirement_sections sec ON sec.id = pl.section_id
    LEFT JOIN LATERAL (
      SELECT o.decided_at, c.id AS class_id, c.title FROM class_outcomes cited
      JOIN class_outcomes o ON o.class_enrollment_id = cited.class_enrollment_id AND o.is_current
        AND (o.kind = 'completion' OR (o.id = cited.id AND o.kind <> 'grade'))
      JOIN classes c ON c.id = o.class_id
      WHERE cited.id = a.outcome_id ORDER BY (o.kind = 'completion') DESC, o.decided_at DESC LIMIT 1
    ) proof ON true
    LEFT JOIN LATERAL (
      SELECT g.id FROM requirement_recognitions g WHERE g.person_id = s.person_id AND g.requirement_id = r.id
        AND g.operation_id = s.operation_id AND g.state = 'recognized'
        AND becomuna_auth.recognition_stands(g.source_class_enrollment_id, g.source_recognition_id)
    ) known ON true
    LEFT JOIN LATERAL (
      SELECT t.* FROM class_enrollments ce JOIN teaches t ON t.class_id = ce.class_id
      WHERE ce.enrollment_id = s.id AND ce.state IN ('pending', 'active') AND t.course_version_id = r.required_course_version_id
      ORDER BY t.starts_at NULLS FIRST, t.class_id LIMIT 1
    ) doing ON true
    LEFT JOIN LATERAL (
      SELECT t.* FROM teaches t WHERE t.deployment_id = s.deployment_id AND t.is_open
        AND t.course_version_id = r.required_course_version_id
      ORDER BY t.starts_at NULLS LAST, t.class_id LIMIT 1
    ) offered ON true
  ), placed AS (
    SELECT i.*, i.choose_count IS NOT NULL
        AND count(*) FILTER (WHERE i.met) OVER section >= least(i.choose_count, count(*) OVER section) AS enough,
      coalesce(before.titles, '{}'::text[]) AS waiting_for, coalesce(before.blocked, false) AS blocked
    FROM item i
    LEFT JOIN LATERAL (
      SELECT array_agg(p.title ORDER BY p.item_order) AS titles, bool_or(p.doing_id IS NULL) AS blocked
      FROM learning_requirement_prerequisites q
      JOIN item p ON p.requirement_id = q.prerequisite_id AND p.enrollment_id = i.enrollment_id AND NOT p.met
      WHERE q.requirement_id = i.requirement_id AND NOT i.met
    ) before ON true
    WINDOW section AS (PARTITION BY i.enrollment_id, i.section_id)
  ), told AS (
    SELECT p.*, CASE WHEN p.waived THEN 'waived' WHEN p.recognized THEN 'recognized' WHEN p.met THEN 'completed'
        WHEN p.doing_id IS NOT NULL THEN CASE WHEN (p.doing_starts AT TIME ZONE p.tz)::date > p.today THEN 'registered' ELSE 'in_progress' END
        WHEN p.enough THEN 'not_needed' WHEN p.blocked THEN 'waiting' ELSE 'available' END AS status
    FROM placed p
  )
  SELECT t.enrollment_id, t.assignment_id, t.requirement_id, t.section_id, t.item_order, t.title, t.description, t.state, t.met, t.status,
    CASE WHEN t.status = 'not_needed' THEN '{}'::text[] ELSE t.waiting_for END,
    NOT t.met AND NOT t.enough AND (coalesce((t.due_at AT TIME ZONE t.tz)::date < t.today, false)
      OR coalesce((t.doing_ends AT TIME ZONE t.tz)::date < t.today, false)),
    CASE WHEN t.met THEN t.proof_class_id ELSE coalesce(t.doing_id, t.offered_id) END,
    CASE WHEN t.met THEN t.proof_title WHEN t.doing_id IS NOT NULL THEN t.doing_title ELSE t.offered_title END,
    CASE WHEN NOT t.met THEN (CASE WHEN t.doing_id IS NOT NULL THEN t.doing_starts ELSE t.offered_starts END AT TIME ZONE t.tz)::date END,
    CASE WHEN NOT t.met THEN (CASE WHEN t.doing_id IS NOT NULL THEN t.doing_ends ELSE t.offered_ends END AT TIME ZONE t.tz)::date END,
    t.status = 'available' AND t.offered_id IS NOT NULL,
    (t.due_at AT TIME ZONE t.tz)::date,
    CASE WHEN t.met THEN (t.decided_at AT TIME ZONE t.tz)::date END
  FROM told t
$$;

-- As 0288, with what a recognition rests on and the day the learner plans.
CREATE OR REPLACE FUNCTION becomuna_auth.program_pathways(p_enrollments uuid[])
RETURNS TABLE (
  enrollment_id uuid, person_id uuid, given_name text, family_name text, is_self boolean,
  deployment_id uuid, deployment_name text, state text, met integer, needed integer, complete boolean,
  sections jsonb, steps jsonb, credentials jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH steps AS MATERIALIZED (
    SELECT i.enrollment_id, jsonb_agg(jsonb_build_object(
      'assignmentId', i.assignment_id, 'requirementId', i.requirement_id, 'sectionId', i.section_id,
      'title', i.title, 'description', i.description, 'state', i.state, 'status', i.status, 'waitingFor', to_jsonb(i.waiting_for), 'late', i.late,
      'classId', i.class_id, 'classTitle', i.class_title, 'classStartsOn', i.class_starts_on, 'classEndsOn', i.class_ends_on,
      'registrationOpen', i.registration_open, 'dueOn', i.due_on, 'completedOn', i.completed_on,
      'plannedOn', plan.planned_on, 'recognizedFrom', known.source, 'recognizedOn', known.decided_on) ORDER BY i.item_order) AS list
    FROM becomuna_auth.program_pathway_items(p_enrollments) i
    LEFT JOIN enrollment_plan_steps plan ON plan.assignment_id = i.assignment_id AND NOT i.met
    LEFT JOIN LATERAL (
      SELECT (g.decided_at AT TIME ZONE becomuna_auth.school_office_timezone(g.operation_id))::date AS decided_on,
        coalesce(g.learned_where, (SELECT c.title || ', ' || d.name FROM class_enrollments ce JOIN classes c ON c.id = ce.class_id
          JOIN deployments d ON d.id = ce.deployment_id WHERE ce.id = g.source_class_enrollment_id),
          (SELECT x.learned_where FROM requirement_recognitions x WHERE x.id = g.source_recognition_id)) AS source
      FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      JOIN requirement_recognitions g ON g.person_id = e.person_id AND g.requirement_id = i.requirement_id AND g.operation_id = d.operation_id AND g.state = 'recognized'
      WHERE e.id = i.enrollment_id AND i.status = 'recognized'
    ) known ON true GROUP BY i.enrollment_id
  ), totals AS MATERIALIZED (SELECT * FROM becomuna_auth.program_pathway_totals(p_enrollments))
  SELECT en.id, en.person_id, person.given_name, person.family_name, en.person_id = becomuna_auth.actor(),
    dep.id, dep.name, en.state, coalesce(t.met, 0), coalesce(t.needed, 0), coalesce(t.complete, false),
    coalesce(t.sections, '[]'::jsonb), coalesce(s.list, '[]'::jsonb),
    CASE WHEN en.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_guardian_read_achievement(en.person_id, dep.operation_id, 'credentials')
      OR becomuna_auth.has_role_permission(dep.operation_id, dep.id, NULL, 'issue_learning_credential')
      OR becomuna_auth.actor_covers(scope.id, 'issue_learning_credential')
    THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('title', c.title, 'kind', c.kind, 'followsPathway', c.follows_pathway,
        'automatic', c.automatic, 'earnedOn', c.earned_on)), '[]'::jsonb)
      FROM becomuna_auth.program_pathway_credentials(en.id) c)
    ELSE '[]'::jsonb END
  FROM enrollments en JOIN deployments dep ON dep.id = en.deployment_id
  JOIN persons person ON person.id = en.person_id
  LEFT JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
  LEFT JOIN totals t ON t.enrollment_id = en.id
  LEFT JOIN steps s ON s.enrollment_id = en.id
  WHERE en.id = ANY(p_enrollments)
$$;

-- As 0288. A requirement staff waived for this person before stays waived when
-- they come back.
CREATE OR REPLACE FUNCTION becomuna_auth.provision_learning_requirements_for_enrollment(
  p_enrollment uuid, p_assigned_by uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE en enrollments%ROWTYPE; dep deployments%ROWTYPE; v_outcome uuid;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active') THEN
    RETURN;
  END IF;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  INSERT INTO learner_requirement_assignments(id, enrollment_id, requirement_id, assigned_by, due_at, state)
  SELECT gen_random_uuid(), en.id, lr.id, p_assigned_by, NULL,
    CASE WHEN EXISTS (SELECT 1 FROM enrollments earlier JOIN deployments d ON d.id = earlier.deployment_id AND d.operation_id = dep.operation_id
      JOIN learner_requirement_assignments a ON a.enrollment_id = earlier.id AND a.requirement_id = lr.id AND a.state = 'waived'
      WHERE earlier.person_id = en.person_id AND earlier.id <> en.id) THEN 'waived' ELSE 'assigned' END
  FROM learning_requirements lr
  WHERE lr.offering_version_id = dep.offering_version_id
    AND NOT EXISTS (SELECT 1 FROM learner_requirement_assignments a
      WHERE a.enrollment_id = en.id AND a.requirement_id = lr.id AND a.state NOT IN ('cancelled', 'expired'))
  ORDER BY lr.id;
  IF FOUND THEN
    FOR v_outcome IN
      SELECT o.id FROM class_outcomes o JOIN class_enrollments ce ON ce.id = o.class_enrollment_id
      WHERE ce.person_id = en.person_id AND ce.deployment_id = en.deployment_id AND o.is_current
      ORDER BY (o.kind = 'completion') DESC, o.decided_at, o.id
    LOOP
      PERFORM becomuna_auth.apply_outcome_to_learner_requirements(v_outcome);
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT a.id, a.requirement_id, a.state FROM learner_requirement_assignments a
  JOIN learning_requirements lr ON lr.id = a.requirement_id AND lr.offering_version_id = dep.offering_version_id
  WHERE a.enrollment_id = en.id AND a.state NOT IN ('cancelled', 'expired')
  ORDER BY a.requirement_id;
END $$;

-- As 0288, for a recognition too.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_pathway_awards() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE version uuid; placement uuid; outcomes uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.enrollments e JOIN public.credential_versions v ON v.award_deployment_id=e.deployment_id
      AND v.state='published' AND v.issues_automatically
      JOIN public.credential_version_pathways w ON w.credential_version_id=v.id WHERE e.id=NEW.enrollment_id) THEN
    RETURN NULL;
  END IF;
  outcomes:=becomuna_auth.pathway_award_outcomes(NEW.enrollment_id);
  IF outcomes IS NULL THEN RETURN NULL; END IF;
  SELECT ce.id INTO placement FROM public.class_enrollments ce JOIN public.class_outcomes o ON o.class_enrollment_id=ce.id
    WHERE o.id=ANY(outcomes) AND ce.enrollment_id=NEW.enrollment_id ORDER BY ce.id LIMIT 1;
  IF placement IS NULL THEN RETURN NULL; END IF;
  FOR version IN SELECT v.id FROM public.enrollments e JOIN public.credential_versions v ON v.award_deployment_id=e.deployment_id
      JOIN public.credential_version_pathways w ON w.credential_version_id=v.id
      WHERE e.id=NEW.enrollment_id AND v.state='published' AND v.issues_automatically ORDER BY v.definition_id LOOP
    BEGIN
      PERFORM becomuna_auth.issue_earned_award(version,placement);
    EXCEPTION WHEN check_violation THEN
      -- The award's end date has passed or its named issuer is gone. Staff see
      -- the learner as finished and without the award.
      INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
      SELECT gen_random_uuid(),v.award_approver_id,'credential.issue_skipped','credential_version',version,now(),
        jsonb_build_object('reason',SQLERRM,CASE TG_TABLE_NAME WHEN 'requirement_recognitions' THEN 'recognitionId' ELSE 'assignmentId' END,NEW.id) FROM public.credential_versions v WHERE v.id=version;
    END;
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER requirement_recognition_issues_awards AFTER UPDATE ON public.requirement_recognitions
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (OLD.state IS DISTINCT FROM NEW.state AND NEW.state = 'recognized')
EXECUTE FUNCTION becomuna_auth.issue_pathway_awards();

-- As 0201, and a certificate of another program that counted this class.
CREATE OR REPLACE FUNCTION becomuna_auth.class_completion_award_active(p_class_enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM class_outcomes o
    JOIN credential_outcome_evidence e ON e.outcome_id = o.id
    JOIN credential_issuances i ON i.id = e.issuance_id
    WHERE o.class_enrollment_id = p_class_enrollment AND o.kind = 'completion' AND i.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM credential_issuances n WHERE n.supersedes_id = i.id))
    OR EXISTS (SELECT 1 FROM requirement_recognitions g WHERE g.source_class_enrollment_id = p_class_enrollment
      AND g.state = 'recognized' AND becomuna_auth.recognition_award_active(g.id))
$$;

-- ---------------------------------------------------------------------------
-- 5. A learner's plan
-- ---------------------------------------------------------------------------

-- Replaces the days given, one per requirement the learner still has; null
-- takes a day away. A new day is not in the past, and a requirement is not
-- planned before one it waits for.
CREATE FUNCTION becomuna_auth.save_enrollment_plan(p_session uuid, p_digest text, p_enrollment uuid, p_assignments uuid[], p_days date[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_recognition_actor(p_session, p_digest, p_enrollment); acc record; v_today date;
BEGIN
  SELECT * INTO acc FROM becomuna_auth.recognition_access(p_enrollment);
  PERFORM 1 FROM enrollments e WHERE e.id = p_enrollment FOR UPDATE;
  IF NOT acc.is_current THEN RAISE EXCEPTION 'enrollment is not current' USING ERRCODE='check_violation'; END IF;
  v_today := (now() AT TIME ZONE becomuna_auth.school_office_timezone(acc.operation_id))::date;
  IF coalesce(cardinality(p_assignments), 0) NOT BETWEEN 1 AND 200 OR cardinality(p_assignments) IS DISTINCT FROM cardinality(p_days)
     OR (SELECT count(DISTINCT x) FROM unnest(p_assignments) x) <> cardinality(p_assignments)
     OR EXISTS (SELECT 1 FROM unnest(p_assignments, p_days) w(id, day)
       LEFT JOIN learner_requirement_assignments a ON a.id = w.id AND a.enrollment_id = p_enrollment AND a.state NOT IN ('cancelled', 'expired')
       LEFT JOIN enrollment_plan_steps s ON s.assignment_id = w.id
       WHERE a.id IS NULL OR w.day > v_today + 3653 OR (w.day < v_today AND w.day IS DISTINCT FROM s.planned_on)) THEN
    RAISE EXCEPTION 'plan is not valid' USING ERRCODE='check_violation';
  END IF;
  DELETE FROM enrollment_plan_steps s USING unnest(p_assignments, p_days) w(id, day) WHERE s.assignment_id = w.id AND w.day IS NULL;
  INSERT INTO enrollment_plan_steps AS s (assignment_id, planned_on, updated_by)
  SELECT w.id, w.day, v_actor FROM unnest(p_assignments, p_days) w(id, day) WHERE w.day IS NOT NULL
  ON CONFLICT (assignment_id) DO UPDATE SET planned_on = excluded.planned_on, updated_by = excluded.updated_by, updated_at = clock_timestamp()
    WHERE s.planned_on <> excluded.planned_on;
  IF EXISTS (WITH item AS MATERIALIZED (SELECT i.requirement_id, s.planned_on FROM becomuna_auth.program_pathway_items(ARRAY[p_enrollment]) i
        JOIN enrollment_plan_steps s ON s.assignment_id = i.assignment_id WHERE i.status IN ('available', 'waiting'))
      SELECT 1 FROM learning_requirement_prerequisites q JOIN item later ON later.requirement_id = q.requirement_id
      JOIN item earlier ON earlier.requirement_id = q.prerequisite_id WHERE later.planned_on < earlier.planned_on) THEN
    RAISE EXCEPTION 'plan puts a later class first' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'enrollment_plan.saved', 'enrollment', p_enrollment, '{}'::jsonb);
  RETURN (SELECT count(*)::integer FROM enrollment_plan_steps s JOIN learner_requirement_assignments a ON a.id = s.assignment_id WHERE a.enrollment_id = p_enrollment);
END $$;

-- ---------------------------------------------------------------------------
-- 6. Who is on track, for staff
-- ---------------------------------------------------------------------------

-- program_learner_progress (0288) with pauses and plans. Paused: staff put the
-- enrollment off to a day. Behind plan: a day the learner planned has passed
-- and that requirement is not started. Nobody is stalled who planned what is
-- next, or whose earlier learning was recognized in the last 30 days.
CREATE FUNCTION becomuna_auth.program_learner_standing(p_deployment uuid)
RETURNS TABLE (enrollment_id uuid, person_id uuid, given_name text, family_name text, status text,
  met integer, needed integer, last_completed_on date, enrolled_on date, current_title text, late_title text,
  returns_on date, planned_title text, planned_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH base AS MATERIALIZED (SELECT * FROM becomuna_auth.program_learner_progress(p_deployment)),
  place AS MATERIALIZED (
    SELECT z.tz, (now() AT TIME ZONE z.tz)::date AS today FROM deployments dep
    CROSS JOIN LATERAL (SELECT becomuna_auth.school_office_timezone(dep.operation_id) AS tz) z WHERE dep.id = p_deployment
  ), next AS MATERIALIZED (
    SELECT DISTINCT ON (i.enrollment_id) i.enrollment_id, i.title, s.planned_on
    FROM becomuna_auth.program_pathway_items(ARRAY(SELECT DISTINCT a.enrollment_id FROM base b
      JOIN learner_requirement_assignments a ON a.enrollment_id = b.enrollment_id JOIN enrollment_plan_steps s ON s.assignment_id = a.id)) i
    JOIN enrollment_plan_steps s ON s.assignment_id = i.assignment_id
    WHERE i.status IN ('available', 'waiting') ORDER BY i.enrollment_id, s.planned_on, i.item_order
  )
  SELECT b.enrollment_id, b.person_id, b.given_name, b.family_name,
    CASE WHEN b.status IN ('left', 'completed') THEN b.status
      WHEN pause.return_on IS NOT NULL THEN 'paused'
      WHEN b.status IN ('late', 'no_requirements') THEN b.status
      WHEN n.planned_on < place.today THEN 'behind_plan'
      WHEN b.status = 'stalled' AND (n.planned_on IS NOT NULL OR EXISTS (SELECT 1 FROM requirement_recognitions g
        WHERE g.enrollment_id = b.enrollment_id AND g.state = 'recognized' AND (g.decided_at AT TIME ZONE place.tz)::date >= place.today - 30)) THEN 'on_track'
      ELSE b.status END,
    b.met, b.needed, b.last_completed_on, b.enrolled_on, b.current_title, b.late_title, pause.return_on, n.title, n.planned_on
  FROM base b CROSS JOIN place
  LEFT JOIN next n ON n.enrollment_id = b.enrollment_id
  LEFT JOIN LATERAL (SELECT f.return_on FROM enrollment_deferrals f JOIN enrollments e ON e.id = f.enrollment_id AND e.state = 'pending'
    WHERE f.enrollment_id = b.enrollment_id AND f.ended_at IS NULL) pause ON true
$$;

-- For enrollment staff, as deployment_program_progress (0288).
CREATE FUNCTION becomuna_auth.deployment_learner_standing(p_deployment uuid, p_status text, p_limit integer, p_after uuid)
RETURNS TABLE (enrollment_id uuid, person_id uuid, given_name text, family_name text, status text,
  met integer, needed integer, last_completed_on date, enrolled_on date, current_title text, late_title text,
  returns_on date, planned_title text, planned_on date, counts jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT dep.id FROM deployments dep
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
    WHERE dep.id = p_deployment AND (becomuna_auth.actor_covers(scope.id, 'write_enrollment')
      OR becomuna_auth.has_role_permission(dep.operation_id, dep.id, NULL, 'write_enrollment'))
  ), everyone AS MATERIALIZED (
    SELECT p.* FROM allowed a CROSS JOIN LATERAL becomuna_auth.program_learner_standing(a.id) p
  ), page AS (
    SELECT e.* FROM everyone e
    WHERE (p_status IS NULL OR e.status = p_status) AND (p_after IS NULL OR
      (lower(coalesce(e.family_name, '')), lower(coalesce(e.given_name, '')), e.enrollment_id) > (
        SELECT lower(coalesce(x.family_name, '')), lower(coalesce(x.given_name, '')), x.enrollment_id FROM everyone x WHERE x.enrollment_id = p_after))
    ORDER BY lower(coalesce(e.family_name, '')), lower(coalesce(e.given_name, '')), e.enrollment_id
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 101)
  )
  -- A row without an enrollment carries the counts when the page is empty.
  SELECT page.*, (SELECT coalesce(jsonb_object_agg(c.status, c.n), '{}'::jsonb)
      FROM (SELECT e.status, count(*) AS n FROM everyone e GROUP BY e.status) c)
  FROM allowed LEFT JOIN page ON true
  ORDER BY lower(coalesce(page.family_name, '')), lower(coalesce(page.given_name, '')), page.enrollment_id
$$;

-- ---------------------------------------------------------------------------
-- 7. Telling people
-- ---------------------------------------------------------------------------

-- A request tells enrollment staff, unless one of them made it. A decision, or
-- a recognition that ends, tells the learner and whoever enrolls for them. The
-- reason stays in the product.
CREATE FUNCTION becomuna_auth.notify_requirement_recognition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE v_recipient uuid; v_assignment uuid; v_state text;
BEGIN
  IF NEW.state = 'requested' THEN
    IF NOT EXISTS (SELECT 1 FROM becomuna_auth.notification_enrollment_staff(NEW.operation_id) s WHERE s = NEW.requested_by) THEN
      INSERT INTO public.notifications(id, person_id, kind, payload, state)
      SELECT md5('requirement-recognition:' || NEW.id::text || ':' || s::text)::uuid, s, 'workflow',
        jsonb_build_object('event', 'requirement.recognition.requested', 'recognitionId', NEW.id::text, 'operationId', NEW.operation_id::text), 'unread'
      FROM becomuna_auth.notification_enrollment_staff(NEW.operation_id) s WHERE s <> NEW.person_id ON CONFLICT (id) DO NOTHING;
    END IF;
    RETURN NULL;
  END IF;
  v_state := CASE NEW.state WHEN 'recognized' THEN 'recognized' WHEN 'declined' THEN 'not_recognized' WHEN 'ended' THEN 'recognition_ended' END;
  IF v_state IS NULL OR OLD.state = NEW.state THEN RETURN NULL; END IF;
  SELECT a.id INTO v_assignment FROM public.learner_requirement_assignments a
    WHERE a.enrollment_id = NEW.enrollment_id AND a.requirement_id = NEW.requirement_id ORDER BY a.created_at DESC, a.id LIMIT 1;
  FOR v_recipient IN SELECT becomuna_auth.notification_learner_and_guardians(NEW.person_id, NEW.operation_id) LOOP
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (md5('requirement-recognition:' || NEW.id::text || ':' || v_state || ':' || v_recipient::text)::uuid, v_recipient, 'workflow',
      jsonb_build_object('event', 'requirement.changed', 'assignmentId', v_assignment::text, 'enrollmentId', NEW.enrollment_id::text,
        'requirementId', NEW.requirement_id::text, 'state', v_state, 'family', v_recipient <> NEW.person_id), 'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER requirement_recognitions_notify AFTER INSERT OR UPDATE OF state ON public.requirement_recognitions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_requirement_recognition();

-- As 0303, with these events.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'study_group' THEN 'Upcoming study group session'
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
    WHEN p_kind='announcement' AND p_payload->>'source'='organization_announcement' THEN 'New announcement'
    WHEN p_kind='reminder' AND p_payload->>'source'='class_starting' THEN 'Your class starts soon'
    WHEN p_kind='reminder' AND p_payload->>'source'='application_waiting' THEN 'Your application still needs information'
    WHEN p_kind='reminder' AND p_payload->>'source'='offer_ending' THEN 'Your offer ends soon'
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
        WHEN 'study_group.scheduled' THEN 'Study group session scheduled'
        WHEN 'study_group.rescheduled' THEN 'Study group session rescheduled'
        WHEN 'study_group.cancelled' THEN 'Study group session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
      WHEN 'session.staff.changed' THEN CASE p_payload->>'change'
        WHEN 'room' THEN 'You are running a room for a class'
        WHEN 'room_ended' THEN 'You no longer run a room for a class'
        WHEN 'substitute' THEN 'You are teaching a class session'
        WHEN 'replaced' THEN 'Someone else is teaching your class session' END
      WHEN 'study_group.invited' THEN 'Study group invitation'
      WHEN 'study_group.permission.requested' THEN 'Your permission is needed for a study group'
      WHEN 'study_group.permission.granted' THEN 'You can take part in a study group'
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'attendance.letter.sent' THEN 'Attendance letter'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'class.seat.offered' THEN 'A class seat is being held'
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'prospect.inquiry.received' THEN 'New question or interest in a program'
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
        WHEN 'expired' THEN 'Program requirement expired'
        WHEN 'recognized' THEN 'Earlier learning recognized'
        WHEN 'not_recognized' THEN 'Earlier learning not recognized'
        WHEN 'recognition_ended' THEN 'Recognition of earlier learning ended' END
      WHEN 'requirement.recognition.requested' THEN 'Earlier learning to look at'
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
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'activity'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'action_required'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'conference.class.clash' THEN 'action_required'
      WHEN 'session.staff.changed' THEN 'action_required'
      WHEN 'study_group.invited' THEN 'action_required'
      WHEN 'study_group.permission.requested' THEN 'action_required'
      WHEN 'study_group.permission.granted' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.letter.sent' THEN 'transactional'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'class.seat.offered' THEN 'action_required'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'prospect.inquiry.received' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'requirement.recognition.requested' THEN 'action_required'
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
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('calendar.event.changed','conference.class.clash','session.staff.changed') THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'communications'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'learning'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','attendance.letter.sent','enrollment.changed',
      'class.seat.offered','admission.application.submitted','prospect.inquiry.received','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed','requirement.recognition.requested',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided',
      'study_group.invited','study_group.permission.requested','study_group.permission.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$function$;

REVOKE ALL ON FUNCTION
  becomuna_auth.recognition_access(uuid),
  becomuna_auth.require_recognition_actor(uuid,text,uuid),
  becomuna_auth.recognition_stands(uuid,uuid),
  becomuna_auth.recognition_sources(uuid),
  becomuna_auth.recognition_award_active(uuid),
  becomuna_auth.program_learner_standing(uuid),
  becomuna_auth.notify_requirement_recognition()
FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION
  becomuna_auth.request_requirement_recognition(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,date),
  becomuna_auth.decide_requirement_recognition(uuid,text,uuid,boolean,text,boolean),
  becomuna_auth.end_requirement_recognition(uuid,text,uuid,text),
  becomuna_auth.enrollment_recognitions(uuid),
  becomuna_auth.list_recognition_requests(uuid,integer,uuid),
  becomuna_auth.reserve_recognition_file(uuid,text,uuid,uuid,text,text,integer,text),
  becomuna_auth.read_recognition_file(uuid,uuid),
  becomuna_auth.finish_recognition_file(uuid,text,uuid,uuid,text,text,text),
  becomuna_auth.remove_recognition_file(uuid,text,uuid,uuid),
  becomuna_auth.save_enrollment_plan(uuid,text,uuid,uuid[],date[]),
  becomuna_auth.deployment_learner_standing(uuid,text,integer,uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.request_requirement_recognition(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,date),
  becomuna_auth.decide_requirement_recognition(uuid,text,uuid,boolean,text,boolean),
  becomuna_auth.end_requirement_recognition(uuid,text,uuid,text),
  becomuna_auth.enrollment_recognitions(uuid),
  becomuna_auth.list_recognition_requests(uuid,integer,uuid),
  becomuna_auth.reserve_recognition_file(uuid,text,uuid,uuid,text,text,integer,text),
  becomuna_auth.read_recognition_file(uuid,uuid),
  becomuna_auth.finish_recognition_file(uuid,text,uuid,uuid,text,text,text),
  becomuna_auth.remove_recognition_file(uuid,text,uuid,uuid),
  becomuna_auth.save_enrollment_plan(uuid,text,uuid,uuid[],date[]),
  becomuna_auth.deployment_learner_standing(uuid,text,integer,uuid)
TO becomuna_app;
