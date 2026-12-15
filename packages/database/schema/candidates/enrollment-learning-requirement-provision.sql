-- Provision offering learning requirements onto a program enrollment (authorized).

CREATE OR REPLACE FUNCTION becomuna_auth.provision_enrollment_learning_requirements(
  p_session uuid, p_digest text, p_enrollment uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  actor_id uuid;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'enrollment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  RETURN QUERY
  SELECT provisioned.assignment_id, provisioned.requirement_id, provisioned.state
  FROM becomuna_auth.provision_learning_requirements_for_enrollment(
    p_enrollment, actor_id) AS provisioned;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.provision_enrollment_learning_requirements(
  uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.provision_enrollment_learning_requirements(
  uuid,text,uuid) TO becomuna_app;

DROP FUNCTION IF EXISTS becomuna_auth.stable_enrollment_requirement_assignment_id(uuid, uuid);