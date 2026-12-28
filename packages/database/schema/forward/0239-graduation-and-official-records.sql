-- 0239: official records and graduation.
--
-- Official grades, transcripts, graduation decisions and diplomas existed, but
-- nothing could turn them on for a program, write its graduation requirements
-- or show how far a student is. An empty or unpublished requirement list also
-- made every student eligible.

-- 1. Official records for a program ----------------------------------------

CREATE TABLE public.official_record_reviews (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  enabled boolean NOT NULL,
  reviewer_name text,
  reviewer_role text,
  reviewed_on date,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  recorded_at timestamptz NOT NULL,
  CONSTRAINT official_record_reviews_review CHECK (NOT enabled OR (reviewer_name IS NOT NULL AND reviewer_role IS NOT NULL AND reviewed_on IS NOT NULL))
);
CREATE INDEX official_record_reviews_current ON public.official_record_reviews(operation_id, recorded_at);
CREATE INDEX ix_official_record_reviews_recorded_by ON public.official_record_reviews(recorded_by);
ALTER TABLE public.official_record_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.official_record_reviews FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.official_records_on(p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM operation_capabilities cap WHERE cap.operation_id = p_operation
    AND cap.capability_code = 'institutional_academic_record' AND cap.enabled)
$$;

-- Issued records cite the switch, so it stays on once any exist.
CREATE FUNCTION becomuna_auth.official_records_in_use(p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM official_academic_grades g WHERE g.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM credit_awards c WHERE c.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM academic_record_issuances i WHERE i.operation_id = p_operation)
    OR EXISTS (SELECT 1 FROM graduation_decisions d WHERE d.operation_id = p_operation)
$$;

CREATE FUNCTION becomuna_auth.list_official_records(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE(operation_id uuid, operation_name text, enabled boolean, in_use boolean,
  reviewer_name text, reviewer_role text, reviewed_on date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  RETURN QUERY
  SELECT o.id, o.name, becomuna_auth.official_records_on(o.id), becomuna_auth.official_records_in_use(o.id),
    r.reviewer_name, r.reviewer_role, r.reviewed_on
  FROM operations o
  LEFT JOIN LATERAL (SELECT latest.* FROM (SELECT * FROM official_record_reviews review
    WHERE review.operation_id = o.id ORDER BY review.recorded_at DESC, review.id DESC LIMIT 1) latest
    WHERE latest.enabled) r ON becomuna_auth.official_records_on(o.id)
  WHERE o.operator_id = p_organization AND o.status = 'active'
  ORDER BY o.name, o.id;
END $$;

CREATE FUNCTION becomuna_auth.set_official_records(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_review uuid, p_enabled boolean,
  p_reviewer_name text, p_reviewer_role text, p_reviewed_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := nullif(btrim(p_reviewer_name), '');
  v_role text := nullif(btrim(p_reviewer_role), '');
  v_registrar uuid;
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  -- One change at a time for a program.
  PERFORM 1 FROM operations WHERE id = p_operation AND operator_id = p_organization AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM official_record_reviews WHERE id = p_review) THEN
    IF EXISTS (SELECT 1 FROM official_record_reviews WHERE id = p_review AND operation_id = p_operation
      AND recorded_by = v_actor AND enabled = p_enabled AND reviewer_name IS NOT DISTINCT FROM v_name
      AND reviewer_role IS NOT DISTINCT FROM v_role AND reviewed_on IS NOT DISTINCT FROM p_reviewed_on) THEN
      RETURN p_review;
    END IF;
    RAISE EXCEPTION 'review replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_enabled IS NULL OR char_length(coalesce(v_name, '')) > 200 OR char_length(coalesce(v_role, '')) > 200
    OR (p_enabled AND (v_name IS NULL OR v_role IS NULL OR p_reviewed_on IS NULL OR p_reviewed_on > current_date)) THEN
    RAISE EXCEPTION 'official records need a review' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT p_enabled AND becomuna_auth.official_records_in_use(p_operation) THEN
    RAISE EXCEPTION 'official records are in use' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO official_record_reviews(id, operation_id, enabled, reviewer_name, reviewer_role, reviewed_on, recorded_by, recorded_at)
  VALUES (p_review, p_operation, p_enabled, v_name, v_role, p_reviewed_on, v_actor, clock_timestamp());
  INSERT INTO capabilities(id, code, name)
  VALUES (md5('becomuna:institutional_academic_record')::uuid, 'institutional_academic_record', 'Official academic records')
  ON CONFLICT (code) DO NOTHING;
  INSERT INTO operation_capabilities(id, operation_id, capability_id, capability_code, enabled)
  SELECT gen_random_uuid(), p_operation, c.id, c.code, p_enabled FROM capabilities c WHERE c.code = 'institutional_academic_record'
  ON CONFLICT (operation_id, capability_id) DO UPDATE SET enabled = excluded.enabled;
  IF p_enabled THEN
    -- 0013 meant registrars to keep these records, but only gave the
    -- permissions where the role already existed.
    v_registrar := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(v_registrar, 'read_academic_record');
    PERFORM becomuna_auth.ensure_role_permission(v_registrar, 'issue_academic_record');
  END IF;
  RETURN p_review;
END $$;

-- 2. Graduation requirements -----------------------------------------------

-- What a registrar confirms because awarded credits cannot show it: service
-- hours, a project, or a requirement met at another school.
CREATE TABLE public.graduation_confirmations (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  student_record_id uuid NOT NULL REFERENCES public.academic_student_records(id),
  requirement_id uuid NOT NULL REFERENCES public.requirements(id),
  note text NOT NULL,
  confirmed_by uuid NOT NULL REFERENCES public.persons(id),
  confirmed_at timestamptz NOT NULL,
  withdrawn_by uuid REFERENCES public.persons(id),
  withdrawn_at timestamptz,
  CONSTRAINT graduation_confirmations_note CHECK (char_length(btrim(note)) BETWEEN 1 AND 500),
  CONSTRAINT graduation_confirmations_withdrawal CHECK ((withdrawn_by IS NULL) = (withdrawn_at IS NULL))
);
CREATE UNIQUE INDEX graduation_confirmations_one_current ON public.graduation_confirmations(operation_id, student_record_id, requirement_id) WHERE withdrawn_at IS NULL;
CREATE INDEX ix_graduation_confirmations_student ON public.graduation_confirmations(student_record_id);
CREATE INDEX ix_graduation_confirmations_requirement ON public.graduation_confirmations(requirement_id);
CREATE INDEX ix_graduation_confirmations_confirmed_by ON public.graduation_confirmations(confirmed_by);
CREATE INDEX ix_graduation_confirmations_withdrawn_by ON public.graduation_confirmations(withdrawn_by);
ALTER TABLE public.graduation_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.graduation_confirmations FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.keeps_official_records(p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record')
    OR becomuna_auth.school_ops_staff(p_operation, 'issue_academic_record')
$$;

-- The learner, someone granted their record, or staff who keep records.
CREATE FUNCTION becomuna_auth.may_read_official_record(p_student uuid, p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM academic_student_records s
    JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
    WHERE s.id = p_student AND (s.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_read_student_record(s.id, p_operation)
      OR becomuna_auth.keeps_official_records(p_operation)))
$$;

-- Each requirement of a list for one student. A credit counts once toward its
-- subject and once toward a total; a correction to a grade keeps its credit.
CREATE FUNCTION becomuna_auth.graduation_lines(p_student uuid, p_set uuid)
RETURNS TABLE(requirement_id uuid, code text, title text, subject text, credits_required numeric,
  credits_earned numeric, is_required boolean, met boolean, line_position integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, r.code, coalesce(v.criteria->>'title', r.title), v.criteria->>'subject',
    (v.criteria->>'credits')::numeric, earned.total, line.required,
    coalesce(earned.total >= (v.criteria->>'credits')::numeric, false)
      OR EXISTS (SELECT 1 FROM graduation_confirmations c WHERE c.operation_id = header.operation_id
        AND c.student_record_id = p_student AND c.requirement_id = r.id AND c.withdrawn_at IS NULL)
      OR EXISTS (SELECT 1 FROM academic_requirement_fulfillments f WHERE f.student_record_id = p_student
        AND f.requirement_set_id = header.id AND f.requirement_key = r.code),
    coalesce((v.criteria->>'position')::integer, 0)
  FROM graduation_requirements header
  JOIN graduation_requirement_lines line ON line.graduation_requirement_id = header.id
  JOIN requirement_versions v ON v.id = line.requirement_version_id
  JOIN requirements r ON r.id = v.requirement_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(a.credits), 0) AS total FROM credit_awards a
    WHERE a.student_record_id = p_student AND a.operation_id = header.operation_id
      AND (v.criteria->>'subject' IS NULL OR lower(btrim(a.subject)) = lower(v.criteria->>'subject'))) earned
  WHERE header.id = p_set
$$;

-- The lists of a program, newest first, each with its requirements in order.
CREATE FUNCTION becomuna_auth.list_graduation_requirements(p_operation uuid)
RETURNS TABLE(requirement_set_id uuid, revision integer, state text, created_at timestamptz, lines jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT becomuna_auth.keeps_official_records(p_operation) THEN
    RAISE EXCEPTION 'graduation requirements not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT g.id, g.revision, g.state, g.created_at,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('title', coalesce(v.criteria->>'title', r.title),
      'subject', v.criteria->>'subject', 'credits', v.criteria->>'credits')
      ORDER BY coalesce((v.criteria->>'position')::integer, 0), r.title), '[]'::jsonb)
     FROM graduation_requirement_lines line
     JOIN requirement_versions v ON v.id = line.requirement_version_id
     JOIN requirements r ON r.id = v.requirement_id
     WHERE line.graduation_requirement_id = g.id)
  FROM graduation_requirements g
  WHERE g.operation_id = p_operation
  ORDER BY g.revision DESC
  LIMIT 50;
END $$;

-- Publishes a complete list and retires the one before it. Requirements keep
-- their identity by title, so a student's confirmations carry over.
CREATE FUNCTION becomuna_auth.publish_graduation_requirements(
  p_session uuid, p_digest text, p_operation uuid, p_set uuid, p_lines jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_owner uuid; v_existing graduation_requirements%ROWTYPE; v_revision integer;
  v_item record; v_criteria jsonb; v_lines jsonb := '[]'::jsonb; v_code text; v_requirement uuid; v_version uuid;
BEGIN
  SELECT operator_id INTO v_owner FROM operations WHERE id = p_operation FOR UPDATE;
  IF NOT becomuna_auth.official_records_on(p_operation) THEN
    RAISE EXCEPTION 'official records are off' USING ERRCODE = 'check_violation';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'graduation requirements are incomplete' USING ERRCODE = 'check_violation';
  END IF;
  FOR v_item IN
    SELECT btrim(l->>'title') AS title, nullif(btrim(l->>'subject'), '') AS subject,
      nullif(l->>'credits', '')::numeric AS credits, ord::integer AS ord
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS u(l, ord) ORDER BY ord
  LOOP
    IF coalesce(char_length(v_item.title), 0) NOT BETWEEN 1 AND 200 OR char_length(coalesce(v_item.subject, '')) > 120
      OR (v_item.credits IS NULL AND v_item.subject IS NOT NULL)
      OR (v_item.credits IS NOT NULL AND (v_item.credits <= 0 OR v_item.credits > 1000)) THEN
      RAISE EXCEPTION 'graduation requirement is invalid' USING ERRCODE = 'check_violation';
    END IF;
    v_lines := v_lines || jsonb_strip_nulls(jsonb_build_object('title', v_item.title, 'subject', v_item.subject,
      'credits', trim_scale(v_item.credits)::text, 'position', v_item.ord));
  END LOOP;
  -- The same name twice, or two counts of the same credits, would mislead.
  IF (SELECT count(DISTINCT lower(l->>'title')) <> count(*)
        OR count(DISTINCT lower(coalesce(l->>'subject', ''))) FILTER (WHERE l ? 'credits') <> count(*) FILTER (WHERE l ? 'credits')
      FROM jsonb_array_elements(v_lines) l) THEN
    RAISE EXCEPTION 'graduation requirement is repeated' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_existing FROM graduation_requirements WHERE id = p_set;
  IF FOUND THEN
    IF v_existing.operation_id = p_operation AND v_lines = (
      SELECT jsonb_agg(v.criteria ORDER BY (v.criteria->>'position')::integer)
      FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
      WHERE line.graduation_requirement_id = p_set) THEN
      RETURN v_existing.revision;
    END IF;
    RAISE EXCEPTION 'graduation requirements payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  UPDATE graduation_requirements SET state = 'retired' WHERE operation_id = p_operation AND state = 'published';
  SELECT coalesce(max(g.revision), 0) + 1 INTO v_revision FROM graduation_requirements g WHERE g.operation_id = p_operation;
  INSERT INTO graduation_requirements(id, operation_id, revision, state) VALUES (p_set, p_operation, v_revision, 'published');
  FOR v_criteria IN SELECT l FROM jsonb_array_elements(v_lines) l LOOP
    v_code := 'graduation:' || md5(p_operation::text || ':' || lower(v_criteria->>'title'));
    INSERT INTO requirements(id, owner_id, code, title) VALUES (gen_random_uuid(), v_owner, v_code, v_criteria->>'title')
    ON CONFLICT (owner_id, code) DO NOTHING;
    SELECT id INTO STRICT v_requirement FROM requirements WHERE owner_id = v_owner AND code = v_code;
    SELECT v.id INTO v_version FROM requirement_versions v
    WHERE v.requirement_id = v_requirement AND v.state = 'published' AND v.criteria = v_criteria LIMIT 1;
    IF NOT FOUND THEN
      v_version := gen_random_uuid();
      INSERT INTO requirement_versions(id, requirement_id, revision, criteria, state)
      SELECT v_version, v_requirement, coalesce(max(v.revision), 0) + 1, v_criteria, 'published'
      FROM requirement_versions v WHERE v.requirement_id = v_requirement;
    END IF;
    INSERT INTO graduation_requirement_lines(id, graduation_requirement_id, requirement_version_id, required)
    VALUES (gen_random_uuid(), p_set, v_version, true);
  END LOOP;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'graduation_requirements.published', 'graduation_requirements', p_set,
    clock_timestamp(), jsonb_build_object('revision', v_revision));
  RETURN v_revision;
END $$;

-- One student against the program's published list.
CREATE FUNCTION becomuna_auth.graduation_progress(p_student uuid, p_operation uuid)
RETURNS TABLE(requirement_set_id uuid, revision integer, requirement_id uuid, title text, subject text,
  credits_required numeric, credits_earned numeric, met boolean,
  confirmation_id uuid, confirmation_note text, confirmed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT becomuna_auth.may_read_official_record(p_student, p_operation) THEN
    RAISE EXCEPTION 'student record not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT g.id, g.revision, l.requirement_id, l.title, l.subject, l.credits_required, l.credits_earned, l.met,
    c.id, c.note, c.confirmed_at
  FROM graduation_requirements g
  CROSS JOIN LATERAL becomuna_auth.graduation_lines(p_student, g.id) l
  LEFT JOIN graduation_confirmations c ON c.operation_id = p_operation AND c.student_record_id = p_student
    AND c.requirement_id = l.requirement_id AND c.withdrawn_at IS NULL
  WHERE g.operation_id = p_operation AND g.state = 'published' AND l.is_required
  ORDER BY l.line_position, l.title;
END $$;

CREATE FUNCTION becomuna_auth.confirm_graduation_requirement(
  p_session uuid, p_digest text, p_confirmation uuid, p_operation uuid, p_student uuid, p_requirement uuid, p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_note text := btrim(p_note); v_existing graduation_confirmations%ROWTYPE;
BEGIN
  PERFORM 1 FROM academic_student_records s JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
  WHERE s.id = p_student FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'student record not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_existing FROM graduation_confirmations WHERE id = p_confirmation;
  IF FOUND THEN
    IF v_existing.operation_id = p_operation AND v_existing.student_record_id = p_student
      AND v_existing.requirement_id = p_requirement AND v_existing.note = v_note THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'confirmation payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM graduation_requirements g
    CROSS JOIN LATERAL becomuna_auth.graduation_lines(p_student, g.id) l
    WHERE g.operation_id = p_operation AND g.state = 'published' AND l.requirement_id = p_requirement AND NOT l.met) THEN
    RAISE EXCEPTION 'requirement is not open for this student' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO graduation_confirmations(id, operation_id, student_record_id, requirement_id, note, confirmed_by, confirmed_at)
  VALUES (p_confirmation, p_operation, p_student, p_requirement, v_note, v_actor, clock_timestamp());
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'graduation_requirement.confirmed', 'graduation_confirmation', p_confirmation,
    clock_timestamp(), jsonb_build_object('studentRecordId', p_student, 'requirementId', p_requirement));
  RETURN p_confirmation;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_graduation_confirmation(p_session uuid, p_digest text, p_confirmation uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; v_row graduation_confirmations%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM graduation_confirmations WHERE id = p_confirmation FOR UPDATE;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_row.operation_id, NULL, NULL, 'issue_academic_record');
  IF v_row.withdrawn_at IS NULL THEN
    UPDATE graduation_confirmations SET withdrawn_by = v_actor, withdrawn_at = clock_timestamp() WHERE id = p_confirmation;
    INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
    VALUES (gen_random_uuid(), v_actor, p_session, 'graduation_requirement.withdrawn', 'graduation_confirmation', p_confirmation,
      clock_timestamp(), jsonb_build_object('studentRecordId', v_row.student_record_id, 'requirementId', v_row.requirement_id));
  END IF;
  RETURN p_confirmation;
END $$;

-- 3. Eligibility and the decision ------------------------------------------

-- An empty, draft or retired list never makes a student eligible.
CREATE OR REPLACE FUNCTION becomuna_auth.graduation_eligibility(p_student uuid, p_requirement uuid)
RETURNS TABLE(student_record_id uuid, requirement_id uuid, required_count bigint, fulfilled_count bigint, eligible boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT sr.id, g.id, counts.needed, counts.met,
    g.state = 'published' AND counts.needed > 0 AND counts.met >= counts.needed
  FROM academic_student_records sr
  JOIN graduation_requirements g ON g.id = p_requirement
  CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE l.is_required) AS needed,
    count(*) FILTER (WHERE l.is_required AND l.met) AS met
    FROM becomuna_auth.graduation_lines(sr.id, g.id) l) counts
  WHERE sr.id = p_student AND becomuna_auth.may_read_official_record(sr.id, g.operation_id)
$$;

-- 0013 plus: a repeated request answers before the requirements are read, only
-- a published list with requirements can approve, and an approval keeps the
-- credits it rested on.
CREATE OR REPLACE FUNCTION becomuna_auth.record_graduation_decision(
  p_session uuid,
  p_digest text,
  p_decision_id uuid,
  p_student uuid,
  p_requirement uuid,
  p_decision text,
  p_prior uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  student academic_student_records%ROWTYPE;
  requirement graduation_requirements%ROWTYPE;
  cap operation_capabilities%ROWTYPE;
  op operations%ROWTYPE;
  prior graduation_decisions%ROWTYPE;
  existing graduation_decisions%ROWTYPE;
  required_count integer;
  fulfilled_count integer;
BEGIN
  SELECT * INTO student FROM academic_student_records WHERE id = p_student;
  SELECT * INTO requirement FROM graduation_requirements WHERE id = p_requirement;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, requirement.operation_id, NULL, NULL, 'issue_academic_record'
  );
  SELECT * INTO cap FROM operation_capabilities
  WHERE operation_id = requirement.operation_id
    AND capability_code = 'institutional_academic_record' AND enabled;
  SELECT * INTO op FROM operations WHERE id = requirement.operation_id;
  IF student.id IS NULL OR requirement.id IS NULL OR cap.id IS NULL
    OR student.institution_id IS DISTINCT FROM op.operator_id
    OR p_decision NOT IN ('approved', 'denied', 'deferred')
  THEN
    RAISE EXCEPTION 'graduation decision is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM graduation_decisions WHERE id = p_decision_id;
  IF FOUND THEN
    IF existing.student_record_id IS DISTINCT FROM p_student
      OR existing.requirement_id IS DISTINCT FROM p_requirement
      OR existing.decision IS DISTINCT FROM p_decision
      OR existing.supersedes_id IS DISTINCT FROM p_prior
    THEN
      RAISE EXCEPTION 'graduation decision payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  SELECT count(*) FILTER (WHERE l.is_required), count(*) FILTER (WHERE l.is_required AND l.met)
  INTO required_count, fulfilled_count
  FROM becomuna_auth.graduation_lines(student.id, requirement.id) l;
  IF p_decision = 'approved' AND (requirement.state <> 'published' OR required_count = 0
    OR fulfilled_count < required_count) THEN
    RAISE EXCEPTION 'graduation requirements are incomplete'
      USING ERRCODE='check_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM graduation_decisions
    WHERE id = p_prior
      AND student_record_id = p_student
      AND requirement_id = p_requirement
    FOR UPDATE;
    IF prior.id IS NULL OR NOT prior.is_current THEN
      RAISE EXCEPTION 'graduation correction source is unavailable'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  INSERT INTO graduation_decisions(
    id, student_record_id, requirement_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    actor_id, decision, decided_at, supersedes_id, is_current
  ) VALUES (
    p_decision_id, p_student, p_requirement, requirement.operation_id,
    cap.id, cap.capability_code, true, actor_id, p_decision,
    clock_timestamp(), p_prior, true
  );
  IF p_prior IS NOT NULL THEN
    UPDATE graduation_decisions SET is_current = false WHERE id = p_prior;
  END IF;
  IF p_decision = 'approved' THEN
    -- Keep the credits this decision rested on.
    INSERT INTO academic_requirement_fulfillments(
      id, student_record_id, requirement_set_id, requirement_key, credit_award_id, decided_by, decided_at
    )
    SELECT gen_random_uuid(), student.id, requirement.id, l.code, award.id, actor_id, clock_timestamp()
    FROM becomuna_auth.graduation_lines(student.id, requirement.id) l
    JOIN credit_awards award ON award.student_record_id = student.id AND award.operation_id = requirement.operation_id
      AND (l.subject IS NULL OR lower(btrim(award.subject)) = lower(l.subject))
    WHERE l.credits_required IS NOT NULL AND l.credits_earned >= l.credits_required
      AND NOT EXISTS (SELECT 1 FROM academic_requirement_fulfillments f WHERE f.student_record_id = student.id
        AND f.requirement_set_id = requirement.id AND f.requirement_key = l.code AND f.credit_award_id = award.id);
  END IF;
  RETURN p_decision_id;
END
$$;

-- 0194 plus: a diploma keeps the names and date printed on it.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_diploma(
  p_session uuid, p_digest text, p_issuance uuid, p_student uuid, p_decision uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
      'graduatedOn', (decision.decided_at AT TIME ZONE 'UTC')::date),
    clock_timestamp()
  );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'diploma.issued', 'academic_record_issuance', p_issuance,
          clock_timestamp(), jsonb_build_object('decisionId', p_decision));
  RETURN p_issuance;
END $$;

-- 4. Issued records --------------------------------------------------------

-- The selected learner's own official records, with any diplomas.
CREATE FUNCTION becomuna_auth.my_official_records(p_operation uuid)
RETURNS TABLE(student_record_id uuid, learner_id uuid, student_number text, diplomas jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, s.person_id, s.student_number, (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id,
      'issuedAt', i.issued_at, 'state', CASE WHEN r.id IS NULL THEN 'issued' ELSE 'revoked' END)
      ORDER BY i.issued_at DESC, i.id), '[]'::jsonb)
    FROM academic_record_issuances i LEFT JOIN diploma_revocations r ON r.issuance_id = i.id
    WHERE i.student_record_id = s.id AND i.operation_id = p_operation AND i.kind = 'diploma')
  FROM academic_student_records s
  JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
  WHERE s.person_id = becomuna_auth.actor()
$$;

-- What the file of an issued transcript or diploma shows. A revoked diploma has
-- no file; a corrected transcript says it was replaced.
CREATE FUNCTION becomuna_auth.issued_record_document(p_issuance uuid)
RETURNS TABLE(kind text, issued_at timestamptz, issuer_name text, student_name text, student_number text,
  snapshot jsonb, superseded boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.kind, i.issued_at,
    coalesce(i.snapshot->>'issuerName', i.snapshot->'metadata'->>'issuer_name', o.legal_name, o.name),
    coalesce(i.snapshot->>'studentName', i.snapshot->'metadata'->>'student_name', concat_ws(' ', p.given_name, p.family_name)),
    coalesce(i.snapshot->>'studentNumber', i.snapshot->>'student_number', s.student_number),
    i.snapshot, EXISTS (SELECT 1 FROM academic_record_issuances n WHERE n.supersedes_id = i.id)
  FROM academic_record_issuances i
  JOIN academic_student_records s ON s.id = i.student_record_id
  JOIN persons p ON p.id = s.person_id
  JOIN organizations o ON o.id = i.issuer_id
  WHERE i.id = p_issuance AND i.kind IN ('transcript', 'diploma')
    AND NOT EXISTS (SELECT 1 FROM diploma_revocations r WHERE r.issuance_id = i.id)
    AND becomuna_auth.may_read_official_record(i.student_record_id, i.operation_id)
$$;

-- 5. Launch checks ---------------------------------------------------------

-- 0172 plus: graduation requirements are about students, so they are not things
-- a program needs before it opens.
CREATE OR REPLACE FUNCTION becomuna_auth.program_review_json(p_version uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  s program_version_settings%ROWTYPE;
  options jsonb := becomuna_auth.program_configuration_options();
  minors boolean;
  ages text;
  org jsonb := '[]'::jsonb;
  families jsonb := '[]'::jsonb;
  acks jsonb := '[]'::jsonb;
  claims jsonb := '[]'::jsonb;
  item record;
  label text;
BEGIN
  SELECT * INTO s FROM program_version_settings WHERE program_version_id = p_version;
  IF s.program_version_id IS NULL THEN
    RETURN NULL;
  END IF;
  minors := s.audience IN ('minors','both');
  ages := CASE
    WHEN s.max_age IS NULL THEN 'ages ' || s.min_age || ' and up'
    ELSE 'ages ' || s.min_age || ' to ' || s.max_age END;

  -- What the organization must do.
  IF minors THEN
    org := org || jsonb_build_object('id', 'staff_screening', 'state', 'pending',
      'label', 'Background checks for every adult who works with learners',
      'reason', 'Because the program serves minors');
  END IF;
  IF s.attendance_style = 'daily_sign_in_out' THEN
    org := org || jsonb_build_object('id', 'sign_in_out', 'state', 'pending',
      'label', 'Daily sign-in and sign-out by an authorized adult',
      'reason', 'Because attendance uses daily sign-in and sign-out');
  END IF;
  IF s.learners_per_adult IS NOT NULL THEN
    org := org || jsonb_build_object('id', 'staffing_ratio', 'state', 'pending',
      'label', 'At least one adult for every ' || s.learners_per_adult || ' learners',
      'reason', 'Because the rules set a learner-to-adult ratio');
  END IF;
  IF s.curriculum_approval_required THEN
    org := org || jsonb_build_object('id', 'curriculum_approval', 'state', 'pending',
      'label', 'Approve the curriculum before classes start',
      'reason', 'Because the rules require curriculum approval');
  END IF;
  IF s.is_credit THEN
    FOR item IN
      SELECT c.position, coalesce(o.name, c.issuer_name) AS issuer
      FROM program_version_credentials c LEFT JOIN organizations o ON o.id = c.issuer_organization_id
      WHERE c.program_version_id = p_version AND c.outcome = 'credit' ORDER BY c.position
    LOOP
      org := org || jsonb_build_object('id', 'credit_issuer_' || item.position, 'state', 'pending',
        'label', 'Confirm ' || item.issuer || ' will award the credit',
        'reason', 'Because the program awards credit');
    END LOOP;
  END IF;
  FOR item IN SELECT f AS key, ord FROM unnest(s.funding_sources) WITH ORDINALITY AS u(f, ord) ORDER BY ord LOOP
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'fundingSources') o WHERE o->>'key' = item.key;
    org := org || jsonb_build_object('id', 'funding_' || item.key, 'state', 'pending',
      'label', 'Confirm the program is approved for ' || lower(coalesce(label, item.key)),
      'reason', 'Because families may pay with ' || lower(coalesce(label, item.key)));
  END LOOP;
  FOR item IN
    SELECT DISTINCT ON (r.id) rv.id AS version_id, r.title, r.jurisdiction_id, j.name AS jurisdiction, owner.name AS owner
    FROM requirements r
    JOIN requirement_versions rv ON rv.requirement_id = r.id AND rv.state = 'published'
    JOIN organizations owner ON owner.id = r.owner_id
    LEFT JOIN jurisdictions j ON j.id = r.jurisdiction_id
    WHERE r.code NOT LIKE 'graduation:%'
      AND ((r.owner_id = s.organization_id AND (r.jurisdiction_id IS NULL OR r.jurisdiction_id = s.jurisdiction_id))
       OR (s.jurisdiction_id IS NOT NULL AND r.jurisdiction_id = s.jurisdiction_id))
    ORDER BY r.id, rv.revision DESC
  LOOP
    org := org || jsonb_build_object('id', 'requirement_' || item.version_id, 'state', 'pending',
      'label', item.title,
      'reason', CASE WHEN item.jurisdiction_id IS NULL THEN 'Because your organization requires it'
                ELSE 'Because ' || item.jurisdiction || ' requires it' END,
      'source', coalesce(item.jurisdiction, item.owner));
  END LOOP;

  -- What families must provide.
  IF minors THEN
    families := families
      || jsonb_build_object('id', 'birth_date', 'state', 'ready',
           'label', 'Each learner''s birth date', 'reason', 'Because the program is for ' || ages)
      || jsonb_build_object('id', 'guardian_contact', 'state', 'ready',
           'label', 'A parent or guardian''s contact details', 'reason', 'Because learners are minors');
  END IF;
  IF s.attendance_style = 'daily_sign_in_out' AND minors THEN
    families := families || jsonb_build_object('id', 'authorized_pickup', 'state', 'ready',
      'label', 'The adults allowed to sign learners in and out',
      'reason', 'Because attendance uses daily sign-in and sign-out');
  END IF;
  IF s.admission = 'application' THEN
    families := families || jsonb_build_object('id', 'application', 'state', 'ready',
      'label', 'An application', 'reason', 'Because learners are admitted by application');
  END IF;
  FOR item IN
    SELECT e.position, e.kind, e.description, e.verification FROM program_version_eligibility_rules e
    WHERE e.program_version_id = p_version ORDER BY e.position
  LOOP
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'eligibilityKinds') o WHERE o->>'key' = item.kind;
    families := families || jsonb_build_object('id', 'eligibility_' || item.position, 'state', 'ready',
      'label', CASE item.verification
        WHEN 'document' THEN 'A document showing: ' || item.description
        WHEN 'self_attested' THEN 'Confirmation that: ' || item.description
        ELSE item.description END,
      'reason', 'Because enrollment depends on ' || lower(coalesce(label, item.kind)));
  END LOOP;

  -- What families will see and acknowledge.
  IF minors THEN
    acks := acks || jsonb_build_object('id', 'guardian_consent', 'state', 'ready',
      'label', 'Guardian consent to participate', 'reason', 'Because learners are minors');
  END IF;
  IF s.refund_policy IS NOT NULL THEN
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'priceModels') o WHERE o->>'key' = s.price_model;
    acks := acks || jsonb_build_object('id', 'refund_terms', 'state', 'ready',
      'label', 'The refund policy', 'reason', 'Because the program charges ' || lower(coalesce(label, s.price_model)));
  END IF;
  IF s.price_model = 'subscription' THEN
    acks := acks || jsonb_build_object('id', 'recurring_billing', 'state', 'ready',
      'label', 'Billing ' || CASE s.billing_interval WHEN 'year' THEN 'each year' ELSE 'each month' END
        || ' until they cancel',
      'reason', 'Because the program is a subscription');
  END IF;
  IF s.waitlist THEN
    acks := acks || jsonb_build_object('id', 'waitlist', 'state', 'ready',
      'label', 'How the waitlist works', 'reason', 'Because places are limited to ' || s.capacity);
  END IF;
  IF s.delivery_mode IN ('online_live','blended','facilitated') THEN
    acks := acks || jsonb_build_object('id', 'online_sessions', 'state', 'ready',
      'label', 'How online sessions work', 'reason', 'Because sessions are held online');
  END IF;

  -- Claims the page makes that need evidence before they are shown as fact.
  IF s.is_credit THEN
    claims := claims || jsonb_build_object('id', 'credit', 'state', 'needs_evidence',
      'label', 'Awards credit', 'reason', 'The issuer''s agreement to award the credit');
  END IF;
  FOR item IN
    SELECT c.position, c.certifying_body FROM program_version_credentials c
    WHERE c.program_version_id = p_version AND c.certifying_body IS NOT NULL ORDER BY c.position
  LOOP
    claims := claims || jsonb_build_object('id', 'certification_' || item.position, 'state', 'needs_evidence',
      'label', 'Prepares learners for ' || item.certifying_body || ' certification',
      'reason', 'Evidence the program is aligned with ' || item.certifying_body);
  END LOOP;
  FOR item IN SELECT f AS key FROM unnest(s.funding_sources) AS u(f) LOOP
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'fundingSources') o WHERE o->>'key' = item.key;
    claims := claims || jsonb_build_object('id', 'funding_' || item.key, 'state', 'needs_evidence',
      'label', 'Accepts ' || lower(coalesce(label, item.key)),
      'reason', 'The funding program''s approval');
  END LOOP;

  RETURN jsonb_build_object(
    'jurisdictionId', s.jurisdiction_id,
    'reviewedRevision', s.reviewed_revision,
    'reviewedAt', s.reviewed_at,
    'current', s.reviewed_revision = s.revision,
    'organization', org, 'families', families, 'acknowledgements', acks, 'claims', claims);
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.official_records_on(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.official_records_in_use(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.keeps_official_records(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.may_read_official_record(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.graduation_lines(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_official_records(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_official_records(uuid, text, uuid, uuid, uuid, boolean, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_graduation_requirements(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.publish_graduation_requirements(uuid, text, uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.graduation_progress(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.confirm_graduation_requirement(uuid, text, uuid, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_graduation_confirmation(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_official_records(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.issued_record_document(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_official_records(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_official_records(uuid, text, uuid, uuid, uuid, boolean, text, text, date) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_graduation_requirements(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_graduation_requirements(uuid, text, uuid, uuid, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.graduation_progress(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.confirm_graduation_requirement(uuid, text, uuid, uuid, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_graduation_confirmation(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_official_records(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.issued_record_document(uuid) TO becomuna_app;
