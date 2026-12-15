-- Shared enrollment learning-requirement provisioning (no session gate).
-- Called from ensure_program_enrollment and provision_enrollment_learning_requirements.

CREATE OR REPLACE FUNCTION becomuna_auth.provision_learning_requirements_for_enrollment(
  p_enrollment uuid, p_assigned_by uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  req_id uuid;
  prior learner_requirement_assignments%ROWTYPE;
  new_id uuid;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active') THEN
  RETURN;
  END IF;
  FOR req_id IN
    SELECT lr.id FROM learning_requirements lr
    WHERE lr.offering_version_id = dep.offering_version_id
    ORDER BY lr.id
  LOOP
    SELECT * INTO prior FROM learner_requirement_assignments
    WHERE enrollment_id = en.id
      AND requirement_id = req_id
      AND state NOT IN ('cancelled', 'expired')
    ORDER BY created_at DESC, id DESC
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT prior.id, prior.requirement_id, prior.state;
      CONTINUE;
    END IF;
    new_id := gen_random_uuid();
    INSERT INTO learner_requirement_assignments(
      id, enrollment_id, requirement_id, assigned_by, due_at, state)
    VALUES (new_id, en.id, req_id, p_assigned_by, NULL, 'assigned');
    RETURN QUERY SELECT new_id, req_id, 'assigned'::text;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.provision_learning_requirements_for_enrollment(
  uuid,uuid) FROM PUBLIC;