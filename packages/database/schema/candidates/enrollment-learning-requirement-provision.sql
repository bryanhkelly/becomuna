-- Provision offering learning requirements onto a program enrollment.
-- Allocate after 0083-admission-offer-conditions.

CREATE OR REPLACE FUNCTION becomuna_auth.stable_enrollment_requirement_assignment_id(
  p_enrollment uuid, p_requirement uuid
) RETURNS uuid
LANGUAGE sql IMMUTABLE AS $$
  SELECT (
    substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 13, 3) || '-' ||
    substr(h, 17, 4) || '-' || substr(h, 21, 12)
  )::uuid
  FROM (
    SELECT md5(p_enrollment::text || '/' || p_requirement::text) AS h
  ) digest;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.stable_enrollment_requirement_assignment_id(
  uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.provision_enrollment_learning_requirements(
  p_session uuid, p_digest text, p_enrollment uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  req_id uuid;
  stable_id uuid;
  prior learner_requirement_assignments%ROWTYPE;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'enrollment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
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
    stable_id := becomuna_auth.stable_enrollment_requirement_assignment_id(
      en.id, req_id);
    RETURN QUERY
      SELECT assigned.assignment_id, assigned.requirement_id, assigned.state
      FROM becomuna_auth.assign_learner_requirement(
        p_session, p_digest, stable_id, en.id, req_id, NULL) AS assigned;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.provision_enrollment_learning_requirements(
  uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.provision_enrollment_learning_requirements(
  uuid,text,uuid) TO becomuna_app;