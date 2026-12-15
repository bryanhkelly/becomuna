-- Learning requirement definition and learner assignment lifecycle.
-- Tables learning_requirements and learner_requirement_assignments are canonical.
-- Allocate after 0080-admission-application-review.

CREATE OR REPLACE FUNCTION becomuna_auth.offering_version_catalog_visible(
  p_offering_version uuid, p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.offering_versions ov
    JOIN public.offerings off ON off.id = ov.offering_id
    JOIN public.programs prog ON prog.id = off.program_id
    WHERE ov.id = p_offering_version
      AND becomuna_auth.actor() IS NOT NULL
      AND (
        becomuna_auth.actor_has_organization_permission(prog.publisher_id, p_permission)
        OR EXISTS (
          SELECT 1
          FROM public.deployments dep
          WHERE dep.offering_version_id = ov.id
            AND becomuna_auth.has_role_permission(
              dep.operation_id, dep.id, NULL, p_permission)
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.offering_version_catalog_visible(uuid,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.learning_requirements_readback(
  p_offering_version uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  requirement_id uuid, offering_version_id uuid,
  course_version_id uuid, competency_version_id uuid,
  required_course_version_id uuid, refresh_after_days integer,
  rule jsonb, created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT lr.id, lr.offering_version_id, lr.course_version_id,
         lr.competency_version_id, lr.required_course_version_id,
         lr.refresh_after_days, lr.rule, lr.created_at
  FROM public.learning_requirements lr
  WHERE lr.offering_version_id = p_offering_version
    AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.offering_version_catalog_visible(p_offering_version, 'read_catalog')
    AND (p_after IS NULL OR lr.id > p_after)
  ORDER BY lr.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.learning_requirements_readback(
  uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learning_requirements_readback(
  uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.define_learning_requirement(
  p_session uuid, p_digest text, p_operation uuid,
  p_requirement uuid, p_offering_version uuid,
  p_course_version uuid, p_competency_version uuid,
  p_required_course_version uuid, p_refresh_after_days integer,
  p_rule jsonb
) RETURNS TABLE (requirement_id uuid, offering_version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  ov offering_versions%ROWTYPE;
  operator uuid;
  prior learning_requirements%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  SELECT * INTO ov FROM offering_versions WHERE id = p_offering_version;
  IF ov.id IS NULL OR ov.state = 'retired' OR p_rule IS NULL OR operator IS NULL
    OR (p_required_course_version IS NULL) = (p_competency_version IS NULL)
    OR (p_refresh_after_days IS NOT NULL AND p_refresh_after_days < 1)
    OR (p_required_course_version IS NOT NULL AND p_required_course_version = p_course_version)
  THEN
    RAISE EXCEPTION 'learning requirement payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM offerings off
    JOIN programs prog ON prog.id = off.program_id
    WHERE off.id = ov.offering_id AND prog.publisher_id = operator
  ) THEN
    RAISE EXCEPTION 'offering version is unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO learning_requirements(
    id, offering_version_id, course_version_id, competency_version_id,
    required_course_version_id, refresh_after_days, rule)
  VALUES (
    p_requirement, p_offering_version, p_course_version, p_competency_version,
    p_required_course_version, p_refresh_after_days, p_rule)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO prior FROM learning_requirements WHERE id = p_requirement;
  IF prior.offering_version_id IS DISTINCT FROM p_offering_version
    OR prior.course_version_id IS DISTINCT FROM p_course_version
    OR prior.competency_version_id IS DISTINCT FROM p_competency_version
    OR prior.required_course_version_id IS DISTINCT FROM p_required_course_version
    OR prior.refresh_after_days IS DISTINCT FROM p_refresh_after_days
    OR prior.rule IS DISTINCT FROM p_rule
  THEN
    RAISE EXCEPTION 'learning requirement replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id, prior.offering_version_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.learner_requirement_assignments_readback(
  p_enrollment uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  assignment_id uuid, enrollment_id uuid, requirement_id uuid,
  assigned_by uuid, due_at timestamptz, state text, outcome_id uuid,
  created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.enrollment_id, a.requirement_id, a.assigned_by,
         a.due_at, a.state, a.outcome_id, a.created_at
  FROM public.learner_requirement_assignments a
  JOIN public.enrollments en ON en.id = a.enrollment_id
  JOIN public.deployments dep ON dep.id = en.deployment_id
  JOIN public.entity_refs scope ON scope.kind = 'operation'
    AND scope.operation_id = dep.operation_id
  WHERE a.enrollment_id = p_enrollment
    AND becomuna_auth.actor() IS NOT NULL
    AND (
      becomuna_auth.enrollment_actor_may_represent(
        becomuna_auth.actor(), en.person_id, dep.operation_id, dep.id, NULL)
      OR becomuna_auth.actor_covers(scope.id, 'write_enrollment')
    )
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.learner_requirement_assignments_readback(
  uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learner_requirement_assignments_readback(
  uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_learner_requirement(
  p_session uuid, p_digest text, p_assignment uuid,
  p_enrollment uuid, p_requirement uuid, p_due_at timestamptz
) RETURNS TABLE (assignment_id uuid, enrollment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  lr learning_requirements%ROWTYPE;
  prior learner_requirement_assignments%ROWTYPE;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  SELECT * INTO lr FROM learning_requirements WHERE id = p_requirement;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active')
    OR lr.id IS NULL OR lr.offering_version_id <> dep.offering_version_id
  THEN
    RAISE EXCEPTION 'learner requirement assignment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  SELECT * INTO prior FROM learner_requirement_assignments
  WHERE enrollment_id = en.id
    AND requirement_id = lr.id
    AND state NOT IN ('cancelled', 'expired')
  ORDER BY created_at DESC, id DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND THEN
    IF prior.id <> p_assignment THEN
      RAISE EXCEPTION 'learner requirement already assigned for enrollment'
        USING ERRCODE = 'unique_violation';
    END IF;
    IF prior.assigned_by IS DISTINCT FROM actor_id
      OR prior.due_at IS DISTINCT FROM p_due_at
    THEN
      RAISE EXCEPTION 'learner requirement assignment replay mismatch'
        USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
      SELECT prior.id, prior.enrollment_id, prior.requirement_id, prior.state;
    RETURN;
  END IF;
  INSERT INTO learner_requirement_assignments(
    id, enrollment_id, requirement_id, assigned_by, due_at, state)
  VALUES (p_assignment, en.id, lr.id, actor_id, p_due_at, 'assigned')
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO prior FROM learner_requirement_assignments WHERE id = p_assignment;
  IF prior.enrollment_id IS DISTINCT FROM en.id
    OR prior.requirement_id IS DISTINCT FROM lr.id
    OR prior.assigned_by IS DISTINCT FROM actor_id
    OR prior.due_at IS DISTINCT FROM p_due_at
  THEN
    RAISE EXCEPTION 'learner requirement assignment replay mismatch'
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT prior.id, prior.enrollment_id, prior.requirement_id, prior.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transition_learner_requirement_assignment(
  p_session uuid, p_digest text, p_assignment uuid,
  p_expected_state text, p_next_state text, p_outcome uuid
) RETURNS TABLE (assignment_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_a learner_requirement_assignments%ROWTYPE;
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  staff boolean;
BEGIN
  SELECT * INTO row_a FROM learner_requirement_assignments WHERE id = p_assignment FOR UPDATE;
  SELECT * INTO en FROM enrollments WHERE id = row_a.enrollment_id;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  IF row_a.id IS NULL OR row_a.state <> p_expected_state THEN
    RAISE EXCEPTION 'stale learner requirement state' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_expected_state <> 'assigned'
    OR p_next_state NOT IN ('satisfied', 'waived', 'cancelled')
    OR (p_next_state = 'satisfied' AND p_outcome IS NULL)
    OR (p_next_state <> 'satisfied' AND p_outcome IS NOT NULL)
  THEN
    RAISE EXCEPTION 'invalid learner requirement transition' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  staff := becomuna_auth.has_role_permission(
    dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_next_state = 'satisfied' THEN
    IF NOT becomuna_auth.enrollment_actor_may_represent(
      actor_id, en.person_id, dep.operation_id, dep.id, NULL)
      AND NOT staff
    THEN
      RAISE EXCEPTION 'learner requirement transition unavailable'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM class_outcomes co
      JOIN class_enrollments ce ON ce.id = co.class_enrollment_id
      JOIN classes c ON c.id = ce.class_id
      WHERE co.id = p_outcome AND co.is_current
        AND ce.person_id = en.person_id
        AND c.deployment_id = dep.id
    ) THEN
      RAISE EXCEPTION 'outcome evidence is unavailable' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE learner_requirement_assignments
    SET state = 'satisfied', outcome_id = p_outcome
    WHERE id = row_a.id AND state = p_expected_state;
    PERFORM becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
      en.person_id, dep.offering_version_id, row_a.requirement_id);
  ELSE
    IF NOT staff THEN
      RAISE EXCEPTION 'learner requirement transition unavailable'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE learner_requirement_assignments
    SET state = p_next_state, outcome_id = NULL
    WHERE id = row_a.id AND state = p_expected_state;
  END IF;
  RETURN QUERY SELECT row_a.id, (SELECT state FROM learner_requirement_assignments WHERE id = row_a.id);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.define_learning_requirement(
  uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.define_learning_requirement(
  uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,jsonb) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.assign_learner_requirement(
  uuid,text,uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assign_learner_requirement(
  uuid,text,uuid,uuid,uuid,timestamptz) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.transition_learner_requirement_assignment(
  uuid,text,uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.transition_learner_requirement_assignment(
  uuid,text,uuid,text,text,uuid) TO becomuna_app;