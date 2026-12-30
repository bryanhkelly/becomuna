-- Grade point averages and academic standing.
--
-- academic_gpa_policies and academic_record_issuances.gpa_policy_id existed,
-- but nothing wrote or used them. Credit is only awarded above zero, so an
-- average taken from awarded credit would leave out every failed class. A
-- class therefore keeps its own credit value.

-- 1. Grade points for a program --------------------------------------------

-- Programs of one institution may grade differently, so each has its own list.
ALTER TABLE public.academic_gpa_policies
  ADD COLUMN IF NOT EXISTS operation_id uuid REFERENCES public.operations(id);
CREATE INDEX IF NOT EXISTS ix_academic_gpa_policies_operation_id ON public.academic_gpa_policies(operation_id);
CREATE UNIQUE INDEX IF NOT EXISTS academic_gpa_policies_one_published ON public.academic_gpa_policies(operation_id) WHERE (state = 'published' AND operation_id IS NOT NULL);
ALTER TABLE public.academic_gpa_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.academic_gpa_policies FROM PUBLIC, becomuna_app;

CREATE TABLE public.class_credit_values (
  class_id uuid PRIMARY KEY REFERENCES public.classes(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  credits numeric(18,6) NOT NULL,
  course_code text,
  set_by uuid NOT NULL REFERENCES public.persons(id),
  set_at timestamptz NOT NULL,
  CONSTRAINT class_credit_values_credits CHECK (credits BETWEEN 0 AND 100),
  CONSTRAINT class_credit_values_code CHECK (course_code = btrim(course_code) AND char_length(course_code) BETWEEN 1 AND 40)
);
CREATE INDEX ix_class_credit_values_set_by ON public.class_credit_values(set_by);
ALTER TABLE public.class_credit_values ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_credit_values FROM PUBLIC, becomuna_app;

CREATE TABLE public.academic_standing_decisions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  student_record_id uuid NOT NULL REFERENCES public.academic_student_records(id),
  term_id uuid NOT NULL REFERENCES public.academic_terms(id),
  standing text NOT NULL,
  note text,
  gpa numeric(18,6),
  gpa_credits numeric(18,6),
  gpa_policy_id uuid REFERENCES public.academic_gpa_policies(id),
  decided_by uuid NOT NULL REFERENCES public.persons(id),
  decided_at timestamptz NOT NULL,
  supersedes_id uuid REFERENCES public.academic_standing_decisions(id),
  is_current boolean NOT NULL DEFAULT true,
  CONSTRAINT academic_standing_decisions_supersedes_id_key UNIQUE (supersedes_id),
  CONSTRAINT academic_standing_decisions_standing CHECK (standing IN ('good', 'warning', 'probation', 'suspension', 'dismissal')),
  CONSTRAINT academic_standing_decisions_note CHECK ((standing = 'good' OR note IS NOT NULL) AND char_length(btrim(note)) BETWEEN 1 AND 500),
  CONSTRAINT academic_standing_decisions_average CHECK (num_nonnulls(gpa, gpa_credits, gpa_policy_id) IN (0, 3))
);
CREATE UNIQUE INDEX academic_standing_decisions_one_current ON public.academic_standing_decisions(operation_id, student_record_id, term_id) WHERE (is_current);
CREATE INDEX ix_academic_standing_decisions_student ON public.academic_standing_decisions(student_record_id);
CREATE INDEX ix_academic_standing_decisions_term ON public.academic_standing_decisions(term_id);
CREATE INDEX ix_academic_standing_decisions_policy ON public.academic_standing_decisions(gpa_policy_id);
CREATE INDEX ix_academic_standing_decisions_decided_by ON public.academic_standing_decisions(decided_by);
ALTER TABLE public.academic_standing_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.academic_standing_decisions FROM PUBLIC, becomuna_app;

-- 0239 plus: a recorded standing also keeps official records on.
CREATE OR REPLACE FUNCTION becomuna_auth.official_records_in_use(p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM official_academic_grades g WHERE g.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM credit_awards c WHERE c.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM academic_record_issuances i WHERE i.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM graduation_decisions d WHERE d.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM academic_standing_decisions s WHERE s.operation_id = p_operation)
$$;

CREATE FUNCTION becomuna_auth.list_gpa_policies(p_operation uuid)
RETURNS TABLE(policy_id uuid, revision integer, state text, created_at timestamptz, rules jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT becomuna_auth.keeps_official_records(p_operation) THEN
    RAISE EXCEPTION 'grade points not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT p.id, p.revision, p.state, p.created_at, p.rules
  FROM academic_gpa_policies p WHERE p.operation_id = p_operation
  ORDER BY p.revision DESC LIMIT 50;
END $$;

-- Publishes a complete list and retires the one before it. A grade without
-- points, such as W or P, is on the record but never in the average.
CREATE FUNCTION becomuna_auth.publish_gpa_policy(
  p_session uuid, p_digest text, p_operation uuid, p_policy uuid, p_grades jsonb,
  p_repeats text, p_minimum_gpa numeric, p_minimum_credits numeric
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_institution uuid; v_existing academic_gpa_policies%ROWTYPE; v_revision integer;
  v_grades jsonb; v_rules jsonb;
BEGIN
  -- Revisions count across the institution, so its programs take turns.
  SELECT operator_id INTO v_institution FROM operations WHERE id = p_operation;
  PERFORM pg_advisory_xact_lock(hashtextextended('gpa-policy:' || v_institution::text, 0));
  IF NOT becomuna_auth.official_records_on(p_operation) THEN
    RAISE EXCEPTION 'official records are off' USING ERRCODE = 'check_violation';
  END IF;
  IF p_grades IS NULL OR jsonb_typeof(p_grades) <> 'array' OR jsonb_array_length(p_grades) NOT BETWEEN 1 AND 40
    OR p_repeats IS NULL OR p_repeats NOT IN ('latest', 'highest', 'all')
    OR p_minimum_gpa IS NULL OR p_minimum_gpa NOT BETWEEN 0 AND 100
    OR p_minimum_credits IS NULL OR p_minimum_credits NOT BETWEEN 0 AND 1000 THEN
    RAISE EXCEPTION 'grade points are incomplete' USING ERRCODE = 'check_violation';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('grade', btrim(g->>'grade'),
    'points', trim_scale((g->>'points')::numeric)::text) ORDER BY ord) INTO v_grades
  FROM jsonb_array_elements(p_grades) WITH ORDINALITY AS u(g, ord);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_grades) g
      WHERE coalesce(char_length(g->>'grade'), 0) NOT BETWEEN 1 AND 40 OR (g->>'points')::numeric NOT BETWEEN 0 AND 100)
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_grades) g WHERE (g->>'points')::numeric > 0)
    OR p_minimum_gpa > (SELECT max((g->>'points')::numeric) FROM jsonb_array_elements(v_grades) g) THEN
    RAISE EXCEPTION 'grade points are incomplete' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(DISTINCT lower(g->>'grade')) <> count(*) FROM jsonb_array_elements(v_grades) g) THEN
    RAISE EXCEPTION 'grade is repeated' USING ERRCODE = 'check_violation';
  END IF;
  v_rules := jsonb_build_object('version', 1, 'grades', v_grades, 'repeats', p_repeats,
    'minimumGpa', trim_scale(p_minimum_gpa)::text, 'minimumCredits', trim_scale(p_minimum_credits)::text);
  SELECT * INTO v_existing FROM academic_gpa_policies WHERE id = p_policy;
  IF FOUND THEN
    IF v_existing.operation_id = p_operation AND v_existing.rules = v_rules THEN
      RETURN v_existing.revision;
    END IF;
    RAISE EXCEPTION 'grade points payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  UPDATE academic_gpa_policies SET state = 'retired' WHERE operation_id = p_operation AND state = 'published';
  SELECT coalesce(max(p.revision), 0) + 1 INTO v_revision FROM academic_gpa_policies p WHERE p.institution_id = v_institution;
  INSERT INTO academic_gpa_policies(id, institution_id, revision, rules, state, operation_id)
  VALUES (p_policy, v_institution, v_revision, v_rules, 'published', p_operation);
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'gpa_policy.published', 'academic_gpa_policy', p_policy,
    clock_timestamp(), jsonb_build_object('revision', v_revision));
  RETURN v_revision;
END $$;

-- 2. What each class is worth ----------------------------------------------

-- Classes with learners taking them for credit, those without a value first.
CREATE FUNCTION becomuna_auth.list_class_credit_values(p_operation uuid, p_limit integer)
RETURNS TABLE(class_id uuid, class_title text, starts_at timestamptz, credits numeric, course_code text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT becomuna_auth.keeps_official_records(p_operation) THEN
    RAISE EXCEPTION 'class credits not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT c.id, c.title, c.starts_at, v.credits, v.course_code
  FROM classes c JOIN deployments d ON d.id = c.deployment_id
  LEFT JOIN class_credit_values v ON v.class_id = c.id
  WHERE d.operation_id = p_operation AND c.state <> 'cancelled'
    AND EXISTS (SELECT 1 FROM class_enrollments e WHERE e.class_id = c.id AND e.credit_mode = 'credit')
  ORDER BY v.class_id IS NOT NULL, c.starts_at DESC NULLS LAST, c.title, c.id
  LIMIT greatest(1, least(coalesce(p_limit, 100), 501));
END $$;

-- Issued transcripts keep the credits they were issued with.
CREATE FUNCTION becomuna_auth.set_class_credit_value(
  p_session uuid, p_digest text, p_operation uuid, p_class uuid, p_credits numeric, p_code text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_code text := nullif(btrim(p_code), ''); v_old class_credit_values%ROWTYPE;
BEGIN
  PERFORM 1 FROM classes c JOIN deployments d ON d.id = c.deployment_id
  WHERE c.id = p_class AND d.operation_id = p_operation FOR UPDATE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'class not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.official_records_on(p_operation) THEN
    RAISE EXCEPTION 'official records are off' USING ERRCODE = 'check_violation';
  END IF;
  IF p_credits IS NULL OR p_credits NOT BETWEEN 0 AND 100 OR char_length(v_code) > 40 THEN
    RAISE EXCEPTION 'class credits are invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_old FROM class_credit_values WHERE class_id = p_class;
  IF v_old.credits = p_credits AND v_old.course_code IS NOT DISTINCT FROM v_code THEN
    RETURN p_class;
  END IF;
  INSERT INTO class_credit_values(class_id, credits, course_code, set_by, set_at)
  VALUES (p_class, p_credits, v_code, v_actor, clock_timestamp())
  ON CONFLICT (class_id) DO UPDATE SET credits = excluded.credits, course_code = excluded.course_code,
    set_by = excluded.set_by, set_at = excluded.set_at;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'class_credits.set', 'class', p_class, clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('credits', trim_scale(p_credits)::text, 'courseCode', v_code,
      'previousCredits', trim_scale(v_old.credits)::text, 'previousCourseCode', v_old.course_code)));
  RETURN p_class;
END $$;

-- 3. The average -----------------------------------------------------------

-- Every current final official grade of a student under one policy, and how it
-- counts: counted, repeated (another attempt counts instead), not_counted (no
-- points or no credits by choice), needs_credits or needs_points.
CREATE FUNCTION becomuna_auth.gpa_lines(p_student uuid, p_policy uuid)
RETURNS TABLE(grade_id uuid, class_id uuid, class_title text, course_code text, term_id uuid, term_name text,
  term_starts date, grade text, credits numeric, points numeric, treatment text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH line AS (
    SELECT g.id AS grade_id, c.id AS class_id, c.title AS class_title, v.course_code, t.id AS term_id,
      concat_ws(', ', y.name, t.name) AS term_name, t.starts_on AS term_starts,
      coalesce(g.result->>'grade', g.result #>> '{}') AS grade,
      coalesce(v.credits, award.credits) AS credits,
      (scale.entry->>'points')::numeric AS points, scale.entry IS NOT NULL AS listed,
      p.rules->>'repeats' AS repeats,
      coalesce(t.starts_on, (e.starts_at AT TIME ZONE 'UTC')::date) AS taken, e.starts_at
    FROM academic_gpa_policies p
    JOIN official_academic_grades g ON g.operation_id = p.operation_id AND g.student_record_id = p_student AND g.is_current
    JOIN class_grade_checkpoints cp ON cp.id = g.grade_checkpoint_id AND cp.kind = 'final'
    JOIN class_enrollments e ON e.id = g.class_enrollment_id
    JOIN classes c ON c.id = e.class_id
    LEFT JOIN class_credit_values v ON v.class_id = c.id
    LEFT JOIN academic_terms t ON t.id = g.term_id
    LEFT JOIN academic_years y ON y.id = t.year_id
    LEFT JOIN LATERAL (SELECT sum(a.credits) AS credits FROM credit_awards a
      JOIN official_academic_grades ag ON ag.id = a.grade_id
      WHERE a.student_record_id = p_student AND ag.class_enrollment_id = g.class_enrollment_id
        AND ag.grade_checkpoint_id = g.grade_checkpoint_id) award ON true
    LEFT JOIN LATERAL (SELECT s AS entry FROM jsonb_array_elements(p.rules->'grades') s
      WHERE lower(s->>'grade') = lower(btrim(coalesce(g.result->>'grade', g.result #>> '{}')))) scale ON true
    WHERE p.id = p_policy
  ), attempt AS (
    SELECT line.*, points IS NOT NULL AND credits > 0 AS scored FROM line
  ), ranked AS (
    SELECT attempt.*, row_number() OVER (
      PARTITION BY scored, coalesce(lower(course_code), grade_id::text)
      ORDER BY CASE WHEN repeats = 'highest' THEN points END DESC NULLS LAST, taken DESC, starts_at DESC, grade_id) AS place
    FROM attempt
  )
  SELECT grade_id, class_id, class_title, course_code, term_id, nullif(term_name, ''), term_starts, grade, credits, points,
    CASE WHEN NOT listed THEN 'needs_points'
      WHEN points IS NULL OR credits = 0 THEN 'not_counted'
      WHEN credits IS NULL THEN 'needs_credits'
      WHEN repeats <> 'all' AND place > 1 THEN 'repeated'
      ELSE 'counted' END
  FROM ranked
$$;

-- The whole average as one value: cumulative with repeats resolved, and each
-- term with every class taken in it. Averages are rounded once, to two places,
-- and compared as shown. An average with classes still unresolved is incomplete.
CREATE FUNCTION becomuna_auth.gpa_summary(p_student uuid, p_policy uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH line AS (SELECT * FROM becomuna_auth.gpa_lines(p_student, p_policy)),
  term AS (
    SELECT term_id, term_name, term_starts,
      round(sum(points * credits) FILTER (WHERE treatment IN ('counted', 'repeated'))
        / sum(credits) FILTER (WHERE treatment IN ('counted', 'repeated')), 2) AS gpa,
      coalesce(sum(credits) FILTER (WHERE treatment IN ('counted', 'repeated')), 0) AS credits
    FROM line WHERE term_id IS NOT NULL GROUP BY term_id, term_name, term_starts
  )
  SELECT jsonb_build_object(
    'policyId', p.id, 'policyRevision', p.revision, 'repeats', p.rules->>'repeats',
    'cumulative', (SELECT to_char(round(sum(points * credits) / sum(credits), 2), 'FM990.00') FROM line WHERE treatment = 'counted'),
    'credits', (SELECT trim_scale(coalesce(sum(credits), 0))::text FROM line WHERE treatment = 'counted'),
    'qualityPoints', (SELECT trim_scale(coalesce(sum(points * credits), 0))::text FROM line WHERE treatment = 'counted'),
    'complete', NOT EXISTS (SELECT 1 FROM line WHERE treatment IN ('needs_credits', 'needs_points')),
    'terms', (SELECT coalesce(jsonb_agg(jsonb_build_object('termId', term_id, 'name', term_name,
      'gpa', to_char(gpa, 'FM990.00'), 'credits', trim_scale(credits)::text) ORDER BY term_starts, term_id), '[]'::jsonb) FROM term),
    'classes', (SELECT coalesce(jsonb_agg(jsonb_build_object('gradeId', grade_id, 'classId', class_id, 'classTitle', class_title,
      'courseCode', course_code, 'termId', term_id, 'termName', term_name, 'grade', grade,
      'credits', trim_scale(credits)::text, 'points', trim_scale(points)::text, 'treatment', treatment)
      ORDER BY term_starts NULLS LAST, class_title, grade_id), '[]'::jsonb) FROM line))
  FROM academic_gpa_policies p WHERE p.id = p_policy
$$;

-- What the average alone suggests. Staff always decide.
CREATE FUNCTION becomuna_auth.suggested_standing(p_summary jsonb, p_rules jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN NOT (p_summary->>'complete')::boolean OR p_summary->>'cumulative' IS NULL
      OR (p_summary->>'credits')::numeric < (p_rules->>'minimumCredits')::numeric THEN NULL
    WHEN (p_summary->>'cumulative')::numeric >= (p_rules->>'minimumGpa')::numeric THEN 'good'
    ELSE 'probation' END
$$;

-- For the student, a verified guardian and staff who keep records.
CREATE FUNCTION becomuna_auth.student_grade_average(p_student uuid, p_operation uuid)
RETURNS TABLE(summary jsonb, minimum_gpa text, minimum_credits text, suggested text, standings jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_policy academic_gpa_policies%ROWTYPE; v_summary jsonb;
BEGIN
  IF p_student IS NULL OR NOT becomuna_auth.may_read_official_record(p_student, p_operation) THEN
    RAISE EXCEPTION 'student record not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_policy FROM academic_gpa_policies WHERE operation_id = p_operation AND state = 'published';
  v_summary := becomuna_auth.gpa_summary(p_student, v_policy.id);
  RETURN QUERY SELECT v_summary, v_policy.rules->>'minimumGpa', v_policy.rules->>'minimumCredits',
    CASE WHEN becomuna_auth.keeps_official_records(p_operation)
      THEN becomuna_auth.suggested_standing(v_summary, v_policy.rules) END,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'termId', s.term_id, 'termName', concat_ws(', ', y.name, t.name),
        'standing', s.standing, 'note', s.note, 'gpa', to_char(s.gpa, 'FM990.00'), 'decidedAt', s.decided_at,
        'corrected', s.supersedes_id IS NOT NULL) ORDER BY t.starts_on DESC, s.id), '[]'::jsonb)
      FROM academic_standing_decisions s JOIN academic_terms t ON t.id = s.term_id JOIN academic_years y ON y.id = t.year_id
      WHERE s.student_record_id = p_student AND s.operation_id = p_operation AND s.is_current);
END $$;

-- 4. Standing --------------------------------------------------------------

-- One current standing for a student and term. A correction names the one it
-- replaces and keeps it. The average it was decided on is kept with it.
CREATE FUNCTION becomuna_auth.record_academic_standing(
  p_session uuid, p_digest text, p_decision uuid, p_operation uuid, p_student uuid, p_term uuid,
  p_standing text, p_note text, p_prior uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_note text := nullif(btrim(p_note), ''); v_existing academic_standing_decisions%ROWTYPE;
  v_current uuid; v_policy uuid; v_summary jsonb;
BEGIN
  PERFORM 1 FROM academic_student_records s JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
  WHERE s.id = p_student FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'student record not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_existing FROM academic_standing_decisions WHERE id = p_decision;
  IF FOUND THEN
    IF v_existing.operation_id = p_operation AND v_existing.student_record_id = p_student AND v_existing.term_id = p_term
      AND v_existing.standing = p_standing AND v_existing.note IS NOT DISTINCT FROM v_note
      AND v_existing.supersedes_id IS NOT DISTINCT FROM p_prior THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'standing payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF NOT becomuna_auth.official_records_on(p_operation) THEN
    RAISE EXCEPTION 'official records are off' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM academic_terms t JOIN academic_years y ON y.id = t.year_id
    WHERE t.id = p_term AND y.operation_id = p_operation) THEN
    RAISE EXCEPTION 'academic term unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_standing IS NULL OR p_standing NOT IN ('good', 'warning', 'probation', 'suspension', 'dismissal')
    OR char_length(v_note) > 500 OR (p_standing <> 'good' AND v_note IS NULL) THEN
    RAISE EXCEPTION 'standing needs a reason' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id INTO v_current FROM academic_standing_decisions
  WHERE operation_id = p_operation AND student_record_id = p_student AND term_id = p_term AND is_current;
  IF v_current IS DISTINCT FROM p_prior THEN
    RAISE EXCEPTION 'standing has changed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id INTO v_policy FROM academic_gpa_policies WHERE operation_id = p_operation AND state = 'published';
  v_summary := becomuna_auth.gpa_summary(p_student, v_policy);
  UPDATE academic_standing_decisions SET is_current = false WHERE id = v_current;
  INSERT INTO academic_standing_decisions(id, operation_id, student_record_id, term_id, standing, note,
    gpa, gpa_credits, gpa_policy_id, decided_by, decided_at, supersedes_id)
  VALUES (p_decision, p_operation, p_student, p_term, p_standing, v_note, (v_summary->>'cumulative')::numeric,
    CASE WHEN v_summary->>'cumulative' IS NOT NULL THEN (v_summary->>'credits')::numeric END,
    CASE WHEN v_summary->>'cumulative' IS NOT NULL THEN v_policy END,
    v_actor, clock_timestamp(), v_current);
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'academic_standing.recorded', 'academic_standing_decision', p_decision,
    clock_timestamp(), jsonb_build_object('studentRecordId', p_student, 'termId', p_term, 'standing', p_standing));
  RETURN p_decision;
END $$;

-- 5. Transcripts -----------------------------------------------------------

-- 0059 plus: when the program has grade points, the transcript keeps the
-- average, how each class counted and the policy that decided it.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_transcript(
  p_session uuid,
  p_digest text,
  p_student uuid,
  p_operation uuid,
  p_issuance uuid,
  p_prior uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  sr academic_student_records%ROWTYPE;
  cap operation_capabilities%ROWTYPE;
  prev academic_record_issuances%ROWTYPE;
  snap jsonb;
  policy uuid;
  average jsonb;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record'
  );
  SELECT * INTO sr FROM academic_student_records WHERE id = p_student FOR UPDATE;
  SELECT * INTO cap FROM operation_capabilities
  WHERE operation_id = p_operation
    AND capability_code = 'institutional_academic_record' AND enabled;
  IF sr.id IS NULL OR cap.id IS NULL OR NOT EXISTS (
    SELECT 1 FROM operations
    WHERE id = p_operation AND operator_id = sr.institution_id
  ) THEN
    RAISE EXCEPTION 'transcript issuance not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM academic_record_issuances
    WHERE id = p_issuance AND student_record_id = sr.id
      AND operation_id = p_operation AND kind = 'transcript'
      AND supersedes_id IS NOT DISTINCT FROM p_prior
  ) THEN
    RETURN p_issuance;
  END IF;
  IF EXISTS (SELECT 1 FROM academic_record_issuances WHERE id = p_issuance) THEN
    RAISE EXCEPTION 'transcript payload conflict' USING ERRCODE='unique_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prev FROM academic_record_issuances
    WHERE id = p_prior FOR UPDATE;
    IF prev.id IS NULL OR prev.student_record_id <> sr.id
      OR prev.operation_id <> p_operation OR prev.kind <> 'transcript'
      OR EXISTS (
        SELECT 1 FROM academic_record_issuances
        WHERE supersedes_id = prev.id
      )
    THEN
      RAISE EXCEPTION 'transcript correction source mismatch'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  PERFORM id FROM official_academic_grades
  WHERE student_record_id = sr.id AND operation_id = p_operation AND is_current
  ORDER BY id FOR UPDATE;
  SELECT jsonb_build_object(
    'student_number', sr.student_number,
    'metadata', jsonb_build_object(
      'version', 2,
      'student_name', concat_ws(' ', person.given_name, person.family_name),
      'issuer_id', issuer.id,
      'issuer_name', coalesce(issuer.legal_name, issuer.name),
      'operation_id', p_operation
    ),
    'grades', coalesce(jsonb_agg(
      jsonb_build_object(
        'grade_id', grade.id,
        'class_id', enrollment.class_id,
        'result', grade.result,
        'credits', coalesce(credit.total, 0),
        'metadata', jsonb_build_object(
          'class_title', class.title,
          'checkpoint_title', checkpoint.title,
          'checkpoint_kind', checkpoint.kind,
          'term_id', term.id,
          'term_name', term.name,
          'year_name', year.name,
          'recorded_credit_units', credit.total::text,
          'credit_awards', coalesce(credit.awards, '[]'::jsonb)
        )
      ) ORDER BY grade.id
    ), '[]'::jsonb)
  ) INTO snap
  FROM official_academic_grades grade
  JOIN class_enrollments enrollment ON enrollment.id = grade.class_enrollment_id
    AND enrollment.person_id = sr.person_id
    AND enrollment.operation_id = p_operation
  JOIN classes class ON class.id = enrollment.class_id
  JOIN class_grade_checkpoints checkpoint
    ON checkpoint.id = grade.grade_checkpoint_id AND checkpoint.class_id = class.id
  JOIN persons person ON person.id = sr.person_id
  JOIN organizations issuer ON issuer.id = sr.institution_id
  LEFT JOIN academic_terms term ON term.id = grade.term_id
  LEFT JOIN academic_years year ON year.id = term.year_id AND year.operation_id = p_operation
  LEFT JOIN LATERAL (
    SELECT sum(award.credits) AS total,
      jsonb_agg(jsonb_build_object(
        'award_id', award.id,
        'grade_id', awarded_grade.id,
        'subject', award.subject,
        'credit_units', award.credits::text
      ) ORDER BY award.id) AS awards
    FROM credit_awards award
    JOIN official_academic_grades awarded_grade ON awarded_grade.id = award.grade_id
    WHERE award.student_record_id = sr.id
      AND award.operation_id = p_operation
      AND award.issuer_id = sr.institution_id
      AND awarded_grade.student_record_id = grade.student_record_id
      AND awarded_grade.operation_id = grade.operation_id
      AND awarded_grade.issuer_id = grade.issuer_id
      AND awarded_grade.class_enrollment_id = grade.class_enrollment_id
      AND awarded_grade.grade_checkpoint_id = grade.grade_checkpoint_id
  ) credit ON true
  WHERE grade.student_record_id = sr.id
    AND grade.operation_id = p_operation
    AND grade.issuer_id = sr.institution_id
    AND grade.is_current
  GROUP BY person.given_name, person.family_name, issuer.id, issuer.legal_name, issuer.name;
  IF snap IS NULL OR jsonb_array_length(snap->'grades') = 0 THEN
    RAISE EXCEPTION 'transcript has no adopted grades'
      USING ERRCODE='check_violation';
  END IF;
  -- A permanent record never carries an average with classes left out.
  SELECT id INTO policy FROM academic_gpa_policies
  WHERE operation_id = p_operation AND state = 'published';
  IF policy IS NOT NULL THEN
    average := becomuna_auth.gpa_summary(sr.id, policy);
    IF NOT (average->>'complete')::boolean THEN
      RAISE EXCEPTION 'grade average is incomplete' USING ERRCODE='check_violation';
    END IF;
    snap := snap || jsonb_build_object('gpa', average);
  END IF;
  INSERT INTO academic_record_issuances(
    id, student_record_id, issuer_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    kind, snapshot, issued_at, supersedes_id, gpa_policy_id
  ) VALUES (
    p_issuance, sr.id, sr.institution_id, p_operation,
    cap.id, cap.capability_code, true, 'transcript', snap,
    clock_timestamp(), p_prior, policy
  );
  INSERT INTO academic_record_grade_pins(id, issuance_id, grade_id)
  SELECT gen_random_uuid(), p_issuance, (entry->>'grade_id')::uuid
  FROM jsonb_array_elements(snap->'grades') AS entries(entry);
  RETURN p_issuance;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.gpa_lines(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.gpa_summary(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.suggested_standing(jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_gpa_policies(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.publish_gpa_policy(uuid, text, uuid, uuid, jsonb, text, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_class_credit_values(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_class_credit_value(uuid, text, uuid, uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.student_grade_average(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_academic_standing(uuid, text, uuid, uuid, uuid, uuid, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_gpa_policies(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_gpa_policy(uuid, text, uuid, uuid, jsonb, text, numeric, numeric) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_class_credit_values(uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_class_credit_value(uuid, text, uuid, uuid, numeric, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.student_grade_average(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_academic_standing(uuid, text, uuid, uuid, uuid, uuid, text, text, uuid) TO becomuna_app;
