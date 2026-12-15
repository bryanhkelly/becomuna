-- Satisfy assigned learner requirements when class outcome evidence matches.

CREATE OR REPLACE FUNCTION becomuna_auth.apply_outcome_to_learner_requirements(p_outcome uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  outcome_row class_outcomes%ROWTYPE;
  ce class_enrollments%ROWTYPE;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  course_version uuid;
  program_enrollment uuid;
BEGIN
  SELECT * INTO outcome_row FROM class_outcomes WHERE id = p_outcome;
  IF outcome_row.id IS NULL OR NOT outcome_row.is_current THEN
    RETURN;
  END IF;
  SELECT * INTO ce FROM class_enrollments WHERE id = outcome_row.class_enrollment_id;
  SELECT * INTO cls FROM classes WHERE id = ce.class_id;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT ca.course_version_id INTO course_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  WHERE cca.class_id = ce.class_id
    AND cca.valid_from <= outcome_row.decided_at
    AND (cca.valid_to IS NULL OR cca.valid_to > outcome_row.decided_at)
  ORDER BY cca.valid_from DESC, cca.id DESC
  LIMIT 1;
  SELECT en.id INTO program_enrollment
  FROM enrollments en
  WHERE en.person_id = ce.person_id
    AND en.deployment_id = dep.id
    AND en.state IN ('pending', 'active', 'completed')
  ORDER BY en.starts_at DESC, en.id DESC
  LIMIT 1;
  IF program_enrollment IS NULL THEN
    RETURN;
  END IF;
  UPDATE learner_requirement_assignments AS a
  SET state = 'satisfied', outcome_id = p_outcome
  FROM learning_requirements AS r
  WHERE a.requirement_id = r.id
    AND a.enrollment_id = program_enrollment
    AND a.state = 'assigned'
    AND r.offering_version_id = dep.offering_version_id
    AND (
      (r.required_course_version_id IS NOT NULL AND course_version IS NOT NULL
        AND r.required_course_version_id = course_version
        AND (r.course_version_id IS NULL OR r.course_version_id = course_version))
      OR (r.competency_version_id IS NOT NULL
        AND outcome_row.result ? 'competencyVersionId'
        AND (outcome_row.result->>'competencyVersionId')::uuid = r.competency_version_id)
    );
  PERFORM becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
    ce.person_id, dep.offering_version_id, satisfied.requirement_id)
  FROM learner_requirement_assignments AS satisfied
  WHERE satisfied.outcome_id = p_outcome
    AND satisfied.state = 'satisfied';
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.apply_outcome_to_learner_requirements(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.reconcile_learner_requirements_for_outcome(
  p_session uuid, p_digest text, p_outcome uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  outcome_row class_outcomes%ROWTYPE;
  ce class_enrollments%ROWTYPE;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO outcome_row FROM class_outcomes WHERE id = p_outcome;
  IF outcome_row.id IS NULL OR NOT outcome_row.is_current THEN
    RAISE EXCEPTION 'outcome is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO ce FROM class_enrollments WHERE id = outcome_row.class_enrollment_id;
  SELECT * INTO cls FROM classes WHERE id = ce.class_id;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF NOT becomuna_auth.has_role_permission(
      dep.operation_id, dep.id, ce.class_id, 'write_enrollment')
    AND NOT becomuna_auth.has_role_permission(
      dep.operation_id, dep.id, ce.class_id, 'write_gradebook')
  THEN
    RAISE EXCEPTION 'outcome reconciliation unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.apply_outcome_to_learner_requirements(p_outcome);
  RETURN QUERY
  SELECT a.id, a.requirement_id, a.state
  FROM learner_requirement_assignments a
  WHERE a.outcome_id = p_outcome
  ORDER BY a.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.reconcile_learner_requirements_for_outcome(
  uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reconcile_learner_requirements_for_outcome(
  uuid,text,uuid) TO becomuna_app;