-- Unallocated Phase 04B completion policy integrity candidate. Apply only to isolated database.
-- Existing outcome evidence/version tables remain canonical.
LOCK TABLE public.completion_policy_versions, public.class_completion_policies IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE public.class_completion_policies ADD CONSTRAINT class_completion_policy_positive_interval CHECK (valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.class_completion_policies ADD CONSTRAINT class_completion_policy_nonoverlap EXCLUDE USING gist (class_id WITH =, tstzrange(valid_from,valid_to,'[)') WITH &&);
CREATE FUNCTION becomuna_auth.protect_published_completion_policy() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.state IN ('published','retired') AND
    ((to_jsonb(NEW)-'state') IS DISTINCT FROM (to_jsonb(OLD)-'state')
      OR (OLD.state='published' AND NEW.state NOT IN ('published','retired'))
      OR (OLD.state='retired' AND NEW.state<>'retired')) THEN
   RAISE EXCEPTION 'published completion policy content is immutable' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION becomuna_auth.protect_published_completion_policy() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER completion_policy_published_immutable BEFORE UPDATE ON public.completion_policy_versions FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_published_completion_policy();

CREATE OR REPLACE FUNCTION becomuna_auth.publish_completion_policy(p_session uuid, p_digest text, p_owner uuid, p_policy uuid, p_code text, p_revision integer, p_requires_course boolean, p_requires_time boolean, p_minimum_minutes integer, p_rules jsonb)
 RETURNS TABLE(policy_id uuid, code text, revision integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE actor_id uuid; existing completion_policy_versions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner, 'write_catalog')
     AND NOT becomuna_auth.actor_has_organization_permission(p_owner, 'manage_organization') THEN
    RAISE EXCEPTION 'completion policy not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM completion_policy_versions WHERE id = p_policy;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_owner OR existing.code IS DISTINCT FROM p_code
       OR existing.revision IS DISTINCT FROM p_revision
       OR existing.requires_course_completion IS DISTINCT FROM p_requires_course
       OR existing.requires_verified_time IS DISTINCT FROM p_requires_time
       OR existing.minimum_verified_minutes IS DISTINCT FROM p_minimum_minutes
       OR existing.rules IS DISTINCT FROM COALESCE(p_rules, '{}'::jsonb) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.code, existing.revision, existing.state;
    RETURN;
  END IF;
  INSERT INTO completion_policy_versions(
    id, owner_id, code, revision, requires_course_completion, requires_verified_time,
    minimum_verified_minutes, rules, state
  ) VALUES (
    p_policy, p_owner, p_code, p_revision, p_requires_course, p_requires_time,
    p_minimum_minutes, COALESCE(p_rules, '{}'::jsonb), 'published'
  );
  RETURN QUERY SELECT p_policy, p_code, p_revision, 'published'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_class_completion_policy(p_session uuid, p_digest text, p_adoption uuid, p_class uuid, p_policy uuid, p_valid_from timestamp with time zone)
 RETURNS TABLE(adoption_id uuid, class_id uuid, policy_id uuid, valid_from timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  policy completion_policy_versions%ROWTYPE;
  existing class_completion_policies%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR dep.id IS NULL THEN
    RAISE EXCEPTION 'completion adoption not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment'
  );
  SELECT * INTO policy FROM completion_policy_versions WHERE id = p_policy FOR SHARE;
  SELECT * INTO existing FROM class_completion_policies WHERE id = p_adoption;
  IF FOUND THEN
    IF existing.class_id IS DISTINCT FROM p_class
       OR existing.policy_version_id IS DISTINCT FROM p_policy
       OR existing.valid_from IS DISTINCT FROM p_valid_from THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_id, existing.policy_version_id, existing.valid_from;
    RETURN;
  END IF;
  IF policy.id IS NULL OR policy.state <> 'published' THEN
    RAISE EXCEPTION 'completion policy unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_valid_from IS NULL OR EXISTS (
    SELECT 1 FROM class_completion_policies cp
    WHERE cp.class_id=p_class AND cp.valid_from>=p_valid_from
  ) THEN
    RAISE EXCEPTION 'completion policy adoption must advance timeline' USING ERRCODE='check_violation';
  END IF;
  UPDATE class_completion_policies
  SET valid_to = p_valid_from
  WHERE class_id = p_class AND valid_from < p_valid_from
    AND (valid_to IS NULL OR valid_to > p_valid_from);
  INSERT INTO class_completion_policies(id, class_id, policy_version_id, valid_from, valid_to)
  VALUES (p_adoption, p_class, p_policy, p_valid_from, NULL);
  RETURN QUERY SELECT p_adoption, p_class, p_policy, p_valid_from;
END $command$;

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
  RETURN QUERY SELECT p_outcome, p_class_enrollment, 'completion'::text, p_policy;
END $command$;
