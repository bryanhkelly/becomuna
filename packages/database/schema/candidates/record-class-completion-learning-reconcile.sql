-- Record class completion and reconcile program learning requirements from the new outcome.

CREATE OR REPLACE FUNCTION becomuna_auth.record_class_completion(p_session uuid, p_digest text, p_class_enrollment uuid, p_outcome uuid, p_policy uuid, p_result jsonb)
 RETURNS TABLE(outcome_id uuid, class_enrollment_id uuid, kind text, policy_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  policy completion_policy_versions%ROWTYPE;
  adoption class_completion_policies%ROWTYPE;
  existing class_outcomes%ROWTYPE;
  verified_minutes numeric(18,6);
  activity_count integer;
  prior_outcome_id uuid;
BEGIN
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL THEN
    RAISE EXCEPTION 'completion not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment'
  );
  SELECT * INTO existing FROM class_outcomes WHERE id = p_outcome;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM p_class_enrollment
       OR existing.completion_policy_version_id IS DISTINCT FROM p_policy
       OR existing.kind IS DISTINCT FROM 'completion'
       OR existing.result IS DISTINCT FROM COALESCE(p_result, '{}'::jsonb) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.apply_outcome_to_learner_requirements(p_outcome);
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.kind,
      existing.completion_policy_version_id;
    RETURN;
  END IF;
  SELECT * INTO policy FROM completion_policy_versions WHERE id = p_policy FOR SHARE;
  IF policy.id IS NULL OR policy.state <> 'published' THEN
    RAISE EXCEPTION 'completion policy unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO adoption FROM class_completion_policies
  WHERE class_id = ce.class_id
    AND policy_version_id = p_policy
    AND valid_from <= now()
    AND (valid_to IS NULL OR valid_to > now())
  ORDER BY valid_from DESC
  LIMIT 1;
  IF adoption.id IS NULL THEN
    RAISE EXCEPTION 'completion policy not adopted for class' USING ERRCODE = 'check_violation';
  END IF;
  IF policy.requires_verified_time THEN
    SELECT COALESCE(SUM(minutes), 0) INTO verified_minutes
    FROM verified_learning_time
    WHERE class_enrollment_id = ce.id
      AND decision = 'verified'
      AND is_current;
    IF verified_minutes < COALESCE(policy.minimum_verified_minutes, 0) THEN
      RAISE EXCEPTION 'verified learning time requirement unmet' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF policy.requires_course_completion THEN
    SELECT count(*) INTO activity_count
    FROM activity_completions
    WHERE class_enrollment_id = ce.id;
    IF activity_count < 1 THEN
      RAISE EXCEPTION 'course completion evidence unmet' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT outcome.id INTO prior_outcome_id
  FROM class_outcomes AS outcome
  WHERE outcome.class_enrollment_id = p_class_enrollment
    AND outcome.kind = 'completion'
    AND outcome.is_current
  ORDER BY outcome.decided_at DESC
  LIMIT 1;
  UPDATE class_outcomes AS outcome
  SET is_current = false
  WHERE outcome.class_enrollment_id = p_class_enrollment
    AND outcome.kind = 'completion'
    AND outcome.is_current;
  INSERT INTO class_outcomes(
    id, class_enrollment_id, kind, result, actor_id, decided_at, is_current,
    completion_policy_version_id, class_id, supersedes_id
  ) VALUES (
    p_outcome, p_class_enrollment, 'completion', COALESCE(p_result, '{}'::jsonb),
    actor_id, now(), true, p_policy, ce.class_id, prior_outcome_id
  );
  INSERT INTO class_outcome_evidence(id, outcome_id, activity_completion_id)
  SELECT gen_random_uuid(), p_outcome, ac.id
  FROM activity_completions ac
  WHERE ac.class_enrollment_id = ce.id
    AND NOT EXISTS (
      SELECT 1 FROM class_outcome_evidence e
      WHERE e.outcome_id = p_outcome AND e.activity_completion_id = ac.id
    );
  INSERT INTO class_outcome_evidence(id, outcome_id, verified_learning_time_id)
  SELECT gen_random_uuid(), p_outcome, vlt.id
  FROM verified_learning_time vlt
  WHERE vlt.class_enrollment_id = ce.id
    AND vlt.decision = 'verified'
    AND vlt.is_current
    AND NOT EXISTS (
      SELECT 1 FROM class_outcome_evidence e
      WHERE e.outcome_id = p_outcome AND e.verified_learning_time_id = vlt.id
    );
  UPDATE class_enrollments AS enrollment
  SET state = 'completed', ends_at = now()
  WHERE enrollment.id = p_class_enrollment AND enrollment.state = 'active';
  PERFORM becomuna_auth.apply_outcome_to_learner_requirements(p_outcome);
  RETURN QUERY SELECT p_outcome, p_class_enrollment, 'completion'::text, p_policy;
END $command$;