-- Unregistered successor to 0239. Do not apply to primary until allocated,
-- registered, independently verified, and authorized.
--
-- Store the actual requirement version confirmed. Publication supersedes
-- confirmations only when eligibility changes or the requirement is removed.
-- A later return to earlier criteria never revives invalidated evidence.
ALTER TABLE public.graduation_confirmations
  ADD COLUMN requirement_version_id uuid REFERENCES public.requirement_versions(id),
  ADD COLUMN requirement_set_id uuid REFERENCES public.graduation_requirements(id),
  ADD COLUMN invalidated_at timestamptz;

-- Historical title-only confirmations cannot prove which version was reviewed.
-- Preserve their notes and identity, but require a new assessment.
UPDATE public.graduation_confirmations SET invalidated_at = clock_timestamp()
WHERE withdrawn_at IS NULL;

ALTER TABLE public.graduation_confirmations ADD CONSTRAINT graduation_confirmations_version_evidence
  CHECK ((requirement_version_id IS NOT NULL AND requirement_set_id IS NOT NULL)
    OR invalidated_at IS NOT NULL OR withdrawn_at IS NOT NULL);
CREATE INDEX ix_graduation_confirmations_requirement_version ON public.graduation_confirmations(requirement_version_id);
CREATE INDEX ix_graduation_confirmations_requirement_set ON public.graduation_confirmations(requirement_set_id);
DROP INDEX public.graduation_confirmations_one_current;
CREATE UNIQUE INDEX graduation_confirmations_one_current
  ON public.graduation_confirmations(operation_id, student_record_id, requirement_id)
  WHERE withdrawn_at IS NULL AND invalidated_at IS NULL;

-- Subject matching and numeric credits have the same semantics as graduation
-- credit evaluation. The requirement's title (case-insensitive identity) and
-- display position are not eligibility criteria. Unknown future fields remain
-- substantive by default. An explicit, current requirement identity permits a
-- presentation-only rename; without identity, do not guess a rename.
CREATE FUNCTION becomuna_auth.graduation_criteria_equivalent(a jsonb, b jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT (a - ARRAY['title','position','subject','credits']) = (b - ARRAY['title','position','subject','credits'])
    AND lower(btrim(a->>'subject')) IS NOT DISTINCT FROM lower(btrim(b->>'subject'))
    AND (a->>'credits')::numeric IS NOT DISTINCT FROM (b->>'credits')::numeric
$$;
REVOKE ALL ON FUNCTION becomuna_auth.graduation_criteria_equivalent(jsonb,jsonb) FROM PUBLIC, becomuna_app;


CREATE OR REPLACE FUNCTION becomuna_auth.graduation_lines(p_student uuid, p_set uuid)
RETURNS TABLE(requirement_id uuid, code text, title text, subject text, credits_required numeric,
  credits_earned numeric, is_required boolean, met boolean, line_position integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, r.code, coalesce(v.criteria->>'title', r.title), v.criteria->>'subject',
    (v.criteria->>'credits')::numeric, earned.total, line.required,
    coalesce(earned.total >= (v.criteria->>'credits')::numeric, false)
      OR EXISTS (SELECT 1 FROM graduation_confirmations c WHERE c.operation_id = header.operation_id
        AND c.student_record_id = p_student AND c.requirement_id = r.id
        AND c.withdrawn_at IS NULL AND c.invalidated_at IS NULL
        AND EXISTS (SELECT 1 FROM requirement_versions confirmed
          WHERE confirmed.id = c.requirement_version_id AND confirmed.requirement_id = r.id
            AND becomuna_auth.graduation_criteria_equivalent(confirmed.criteria, v.criteria)))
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

CREATE OR REPLACE FUNCTION becomuna_auth.list_graduation_requirements(p_operation uuid)
RETURNS TABLE(requirement_set_id uuid, revision integer, state text, created_at timestamptz, lines jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT becomuna_auth.keeps_official_records(p_operation) THEN
    RAISE EXCEPTION 'graduation requirements not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT g.id, g.revision, g.state, g.created_at,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('requirementId', r.id, 'title', coalesce(v.criteria->>'title', r.title),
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

CREATE OR REPLACE FUNCTION becomuna_auth.publish_graduation_requirements(
  p_session uuid, p_digest text, p_operation uuid, p_set uuid, p_lines jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_owner uuid; v_existing graduation_requirements%ROWTYPE; v_revision integer; v_previous_set uuid;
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
      nullif(l->>'credits', '')::numeric AS credits, nullif(l->>'requirementId', '')::uuid AS requirement_id, ord::integer AS ord
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS u(l, ord) ORDER BY ord
  LOOP
    IF coalesce(char_length(v_item.title), 0) NOT BETWEEN 1 AND 200 OR char_length(coalesce(v_item.subject, '')) > 120
      OR (v_item.credits IS NULL AND v_item.subject IS NOT NULL)
      OR (v_item.credits IS NOT NULL AND (v_item.credits <= 0 OR v_item.credits > 1000)) THEN
      RAISE EXCEPTION 'graduation requirement is invalid' USING ERRCODE = 'check_violation';
    END IF;
    v_lines := v_lines || jsonb_strip_nulls(jsonb_build_object('title', v_item.title, 'subject', v_item.subject,
      'credits', trim_scale(v_item.credits)::text, 'position', v_item.ord,
      'requirementId', v_item.requirement_id));
  END LOOP;
  -- The same name twice, or two counts of the same credits, would mislead.
  IF (SELECT count(DISTINCT lower(l->>'title')) <> count(*)
        OR count(DISTINCT lower(coalesce(l->>'subject', ''))) FILTER (WHERE l ? 'credits') <> count(*) FILTER (WHERE l ? 'credits')
        OR count(DISTINCT l->>'requirementId') FILTER (WHERE l ? 'requirementId') <> count(*) FILTER (WHERE l ? 'requirementId')
      FROM jsonb_array_elements(v_lines) l) THEN
    RAISE EXCEPTION 'graduation requirement is repeated' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_existing FROM graduation_requirements WHERE id = p_set;
  IF FOUND THEN
    IF v_existing.operation_id = p_operation AND
      (SELECT jsonb_agg(l - 'requirementId' ORDER BY (l->>'position')::integer) FROM jsonb_array_elements(v_lines) l) = (
      SELECT jsonb_agg(v.criteria ORDER BY (v.criteria->>'position')::integer)
      FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
      WHERE line.graduation_requirement_id = p_set)
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_lines) l
        WHERE l ? 'requirementId' AND NOT EXISTS (
          SELECT 1 FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
          WHERE line.graduation_requirement_id = p_set AND v.requirement_id = (l->>'requirementId')::uuid
            AND v.criteria = l - 'requirementId'
        )
      ) THEN
      RETURN v_existing.revision;
    END IF;
    RAISE EXCEPTION 'graduation requirements payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT id INTO v_previous_set FROM graduation_requirements WHERE operation_id = p_operation AND state = 'published';
  UPDATE graduation_requirements SET state = 'retired' WHERE operation_id = p_operation AND state = 'published';
  SELECT coalesce(max(g.revision), 0) + 1 INTO v_revision FROM graduation_requirements g WHERE g.operation_id = p_operation;
  INSERT INTO graduation_requirements(id, operation_id, revision, state) VALUES (p_set, p_operation, v_revision, 'published');
  FOR v_criteria IN SELECT l FROM jsonb_array_elements(v_lines) l LOOP
    -- Explicit identity is valid only for a member of the immediately preceding
    -- published list. An omitted identity keeps a same-title active member,
    -- otherwise falls back to the historical title-keyed contract.
    v_requirement := NULL;
    IF v_criteria ? 'requirementId' THEN
      SELECT v.requirement_id INTO v_requirement
      FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
      WHERE line.graduation_requirement_id = v_previous_set
        AND v.requirement_id = (v_criteria->>'requirementId')::uuid;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'requirement identity is not in the published list' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT v.requirement_id INTO v_requirement
      FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
      WHERE line.graduation_requirement_id = v_previous_set
        AND lower(v.criteria->>'title') = lower(v_criteria->>'title')
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) claimed
          WHERE claimed->>'requirementId' = v.requirement_id::text);
      IF NOT FOUND THEN
        v_code := 'graduation:' || md5(p_operation::text || ':' || lower(v_criteria->>'title'));
        SELECT id INTO v_requirement FROM requirements WHERE owner_id = v_owner AND code = v_code;
        -- If the old title's identity is still in use under a different title,
        -- a newly added requirement with the old title must be a different item.
        IF EXISTS (
          SELECT 1 FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
          WHERE line.graduation_requirement_id = v_previous_set AND v.requirement_id = v_requirement
        ) THEN
          v_requirement := NULL;
          v_code := 'graduation:' || md5(p_set::text || ':' || (v_criteria->>'position'));
        END IF;
        IF v_requirement IS NULL THEN
          INSERT INTO requirements(id, owner_id, code, title) VALUES (gen_random_uuid(), v_owner, v_code, v_criteria->>'title')
          ON CONFLICT (owner_id, code) DO NOTHING;
          SELECT id INTO STRICT v_requirement FROM requirements WHERE owner_id = v_owner AND code = v_code;
        END IF;
      END IF;
    END IF;
    IF EXISTS (
      SELECT 1 FROM graduation_requirement_lines line JOIN requirement_versions v ON v.id = line.requirement_version_id
      WHERE line.graduation_requirement_id = p_set AND v.requirement_id = v_requirement
    ) THEN
      RAISE EXCEPTION 'graduation requirement identity is repeated' USING ERRCODE = 'check_violation';
    END IF;
    v_criteria := v_criteria - 'requirementId';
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
  -- The operation row lock serializes publication and confirmation. Invalidate
  -- changed/removed requirements rather than deleting or relabeling evidence.
  UPDATE graduation_confirmations c SET invalidated_at = clock_timestamp()
  WHERE c.operation_id = p_operation AND c.withdrawn_at IS NULL AND c.invalidated_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM graduation_requirement_lines line
      JOIN requirement_versions v ON v.id = line.requirement_version_id
      JOIN requirement_versions confirmed ON confirmed.id = c.requirement_version_id
      WHERE line.graduation_requirement_id = p_set AND v.requirement_id = c.requirement_id
        AND confirmed.requirement_id = c.requirement_id
        AND becomuna_auth.graduation_criteria_equivalent(confirmed.criteria, v.criteria)
    );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'graduation_requirements.published', 'graduation_requirements', p_set,
    clock_timestamp(), jsonb_build_object('revision', v_revision));
  RETURN v_revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.graduation_progress(p_student uuid, p_operation uuid)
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
    AND c.requirement_id = l.requirement_id AND c.withdrawn_at IS NULL AND c.invalidated_at IS NULL
    AND EXISTS (
      SELECT 1 FROM graduation_requirement_lines line
      JOIN requirement_versions current_version ON current_version.id = line.requirement_version_id
      JOIN requirement_versions confirmed ON confirmed.id = c.requirement_version_id
      WHERE line.graduation_requirement_id = g.id AND current_version.requirement_id = l.requirement_id
        AND confirmed.requirement_id = l.requirement_id
        AND becomuna_auth.graduation_criteria_equivalent(confirmed.criteria, current_version.criteria)
    )
  WHERE g.operation_id = p_operation AND g.state = 'published' AND l.is_required
  ORDER BY l.line_position, l.title;
END $$;

-- The application must submit the published set actually reviewed by staff.
-- Release the API and UI that send this value before registering this candidate.
CREATE FUNCTION becomuna_auth.confirm_graduation_requirement(
  p_session uuid, p_digest text, p_confirmation uuid, p_operation uuid, p_student uuid, p_requirement uuid, p_expected_set uuid, p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record');
  v_note text := btrim(p_note); v_existing graduation_confirmations%ROWTYPE; v_version uuid;
BEGIN
  -- Publication uses the same lock before editing a requirement list.
  PERFORM 1 FROM operations WHERE id = p_operation FOR UPDATE;
  PERFORM 1 FROM academic_student_records s JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
  WHERE s.id = p_student FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'student record not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_existing FROM graduation_confirmations WHERE id = p_confirmation;
  IF FOUND THEN
    IF v_existing.operation_id = p_operation AND v_existing.student_record_id = p_student
      AND v_existing.requirement_id = p_requirement AND v_existing.requirement_set_id = p_expected_set
      AND v_existing.note = v_note THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'confirmation payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT v.id INTO v_version FROM graduation_requirements g
    JOIN graduation_requirement_lines line ON line.graduation_requirement_id = g.id
    JOIN requirement_versions v ON v.id = line.requirement_version_id AND v.requirement_id = p_requirement
    CROSS JOIN LATERAL becomuna_auth.graduation_lines(p_student, g.id) l
    WHERE g.operation_id = p_operation AND g.id = p_expected_set AND g.state = 'published'
      AND l.requirement_id = p_requirement AND NOT l.met;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'graduation requirement revision conflict or requirement is not open for this student' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO graduation_confirmations(id, operation_id, student_record_id, requirement_id, requirement_version_id, requirement_set_id, note, confirmed_by, confirmed_at)
  VALUES (p_confirmation, p_operation, p_student, p_requirement, v_version, p_expected_set, v_note, v_actor, clock_timestamp());
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'graduation_requirement.confirmed', 'graduation_confirmation', p_confirmation,
    clock_timestamp(), jsonb_build_object('studentRecordId', p_student, 'requirementId', p_requirement, 'requirementVersionId', v_version, 'requirementSetId', p_expected_set));
  RETURN p_confirmation;
END $$;

-- Never let a caller bypass the observation guard using the 0239 signature.
REVOKE ALL ON FUNCTION becomuna_auth.confirm_graduation_requirement(uuid, text, uuid, uuid, uuid, uuid, text) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.confirm_graduation_requirement(uuid, text, uuid, uuid, uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.confirm_graduation_requirement(uuid, text, uuid, uuid, uuid, uuid, uuid, text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_graduation_confirmation(p_session uuid, p_digest text, p_confirmation uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; v_row graduation_confirmations%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM graduation_confirmations WHERE id = p_confirmation;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_row.operation_id, NULL, NULL, 'issue_academic_record');
  PERFORM 1 FROM operations WHERE id = v_row.operation_id FOR UPDATE;
  SELECT * INTO v_row FROM graduation_confirmations WHERE id = p_confirmation FOR UPDATE;
  IF v_row.withdrawn_at IS NULL THEN
    UPDATE graduation_confirmations SET withdrawn_by = v_actor, withdrawn_at = clock_timestamp() WHERE id = p_confirmation;
    INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
    VALUES (gen_random_uuid(), v_actor, p_session, 'graduation_requirement.withdrawn', 'graduation_confirmation', p_confirmation,
      clock_timestamp(), jsonb_build_object('studentRecordId', v_row.student_record_id, 'requirementId', v_row.requirement_id));
  END IF;
  RETURN p_confirmation;
END $$;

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
  -- Re-read the set after serializing against publish, confirm and withdrawal.
  PERFORM 1 FROM operations WHERE id = requirement.operation_id FOR UPDATE;
  SELECT * INTO requirement FROM graduation_requirements WHERE id = p_requirement;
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
