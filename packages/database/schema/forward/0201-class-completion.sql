-- 0201-class-completion (WS-PRODUCT-COHESION, product-owner directed,
-- December 27: teachers and registrars both record class completion).
--
-- 1. A teacher or instructor of a class records completion for the learners on
--    their roster, through the narrow permission record_completion. It allows
--    nothing else: not enrollment, not the policy, not undoing.
-- 2. Registrars (write_enrollment) and organization administrators
--    (manage_completion) record for any class in their scope, choose the
--    class's completion policy, and undo a completion with a reason.
-- 3. A policy that requires course completion now needs every activity of the
--    class's adopted course, not one. A policy may also require a final grade
--    with the rule {"requiresFinalGrade": true}.
-- 4. Undoing reopens the enrollment as it was. It is refused while a
--    certificate or badge that rests on the completion is unrevoked, and once
--    a funding claim or a repeat authorization uses it.

CREATE TABLE public.class_completion_reversals (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  outcome_id uuid NOT NULL UNIQUE REFERENCES public.class_outcomes(id),
  class_enrollment_id uuid NOT NULL REFERENCES public.class_enrollments(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  reason text NOT NULL,
  reversed_at timestamptz NOT NULL,
  CONSTRAINT class_completion_reversals_reason CHECK (reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 1000)
);
CREATE INDEX class_completion_reversals_enrollment ON public.class_completion_reversals (class_enrollment_id, reversed_at);
REVOKE ALL ON public.class_completion_reversals FROM PUBLIC, becomuna_app;

INSERT INTO public.permissions(id, code) VALUES
  (md5('0201-permission:record_completion')::uuid, 'record_completion'),
  (md5('0201-permission:manage_completion')::uuid, 'manage_completion')
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.role_permissions(id, role_id, permission_id)
SELECT md5('0201-role-permission:' || v.role_code || ':' || v.permission_code)::uuid, r.id, p.id
FROM (VALUES
  ('teacher', 'record_completion'),
  ('organization_administrator', 'manage_completion')
) AS v(role_code, permission_code)
JOIN public.roles r ON r.code = v.role_code
JOIN public.permissions p ON p.code = v.permission_code
ON CONFLICT DO NOTHING;

-- What the actor may do about completion in one class: manage, record or
-- nothing (null). Recording needs a current teaching assignment as well.
CREATE FUNCTION becomuna_auth.class_completion_authority(p_class uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_operation uuid; v_deployment uuid; v_operator uuid; v_ref uuid; v_permission text;
BEGIN
  SELECT d.operation_id, d.id, o.operator_id INTO v_operation, v_deployment, v_operator
  FROM classes c JOIN deployments d ON d.id = c.deployment_id
  JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
  WHERE c.id = p_class;
  IF v_operation IS NULL THEN RETURN NULL; END IF;
  PERFORM becomuna_auth.require_workspace_operation(v_operation);
  SELECT e.id INTO v_ref FROM entity_refs e WHERE e.kind = 'operation' AND e.operation_id = v_operation;
  FOREACH v_permission IN ARRAY ARRAY['write_enrollment', 'manage_completion'] LOOP
    IF becomuna_auth.has_role_permission(v_operation, v_deployment, p_class, v_permission)
      OR becomuna_auth.actor_has_organization_permission(v_operator, v_permission)
      OR (v_ref IS NOT NULL AND becomuna_auth.actor_covers(v_ref, v_permission)) THEN
      RETURN 'manage';
    END IF;
  END LOOP;
  IF becomuna_auth.has_role_permission(v_operation, v_deployment, p_class, 'record_completion')
    AND EXISTS (
      SELECT 1 FROM class_staff_assignments a
      WHERE a.class_id = p_class AND a.person_id = becomuna_auth.actor()
        AND a.role IN ('teacher', 'instructor')
        AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())) THEN
    RETURN 'record';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_completion_authority(uuid) FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.current_class_completion_policy(p_class uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT a.policy_version_id
  FROM class_completion_policies a JOIN completion_policy_versions v ON v.id = a.policy_version_id
  WHERE a.class_id = p_class AND v.state = 'published'
    AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
  ORDER BY a.valid_from DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.current_class_completion_policy(uuid) FROM PUBLIC, becomuna_app;

-- One learner's evidence against one policy. The command and the page read the
-- same answer, so what the page calls ready is what the command accepts.
CREATE FUNCTION becomuna_auth.class_completion_evidence(p_class_enrollment uuid, p_policy uuid)
RETURNS TABLE (
  activity_count integer,
  completed_activity_count integer,
  verified_minutes numeric,
  final_grade_recorded boolean,
  missing text[]
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH ce AS (SELECT * FROM class_enrollments WHERE id = p_class_enrollment),
  required AS (
    SELECT DISTINCT a.id
    FROM ce JOIN class_curriculum_adoptions cca ON cca.class_id = ce.class_id
      AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
    JOIN course_adoptions ca ON ca.id = cca.adoption_id
    JOIN course_units u ON u.course_version_id = ca.course_version_id
    JOIN lessons l ON l.unit_id = u.id JOIN activities a ON a.lesson_id = l.id
  ),
  facts AS (
    SELECT
      (SELECT count(*)::integer FROM required) AS activities,
      (SELECT count(DISTINCT ac.activity_id)::integer FROM activity_completions ac
        JOIN required r ON r.id = ac.activity_id
        WHERE ac.class_enrollment_id = p_class_enrollment) AS completed,
      (SELECT coalesce(sum(v.minutes), 0) FROM verified_learning_time v
        WHERE v.class_enrollment_id = p_class_enrollment AND v.decision = 'verified' AND v.is_current) AS minutes,
      EXISTS (SELECT 1 FROM class_outcomes o
        JOIN class_grade_checkpoints cp ON cp.id = o.grade_checkpoint_id AND cp.kind = 'final'
        WHERE o.class_enrollment_id = p_class_enrollment AND o.kind = 'grade' AND o.is_current) AS graded
  )
  SELECT f.activities, f.completed, f.minutes, f.graded,
    array_remove(ARRAY[
      CASE WHEN v.requires_course_completion AND (f.activities = 0 OR f.completed < f.activities) THEN 'activities' END,
      CASE WHEN v.requires_verified_time AND f.minutes < coalesce(v.minimum_verified_minutes, 0) THEN 'verified_time' END,
      CASE WHEN v.rules @> '{"requiresFinalGrade": true}'::jsonb AND NOT f.graded THEN 'final_grade' END
    ], NULL)
  FROM facts f, completion_policy_versions v WHERE v.id = p_policy
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_completion_evidence(uuid, uuid) FROM PUBLIC, becomuna_app;

-- The policy a class uses, and what the reader may do. Nobody else gets a row.
CREATE FUNCTION becomuna_auth.class_completion_settings(p_class uuid)
RETURNS TABLE (
  authority text,
  policy_id uuid,
  code text,
  revision integer,
  requires_course_completion boolean,
  minimum_verified_minutes integer,
  requires_final_grade boolean,
  has_final_checkpoint boolean
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT a.authority, v.id, v.code, v.revision, v.requires_course_completion, v.minimum_verified_minutes,
    v.rules @> '{"requiresFinalGrade": true}'::jsonb,
    EXISTS (SELECT 1 FROM class_grade_checkpoints cp WHERE cp.class_id = p_class AND cp.kind = 'final')
  FROM (SELECT becomuna_auth.class_completion_authority(p_class) AS authority) a
  LEFT JOIN completion_policy_versions v ON v.id = becomuna_auth.current_class_completion_policy(p_class)
  WHERE a.authority IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_completion_settings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_completion_settings(uuid) TO becomuna_app;

-- The latest published revision of each policy of the class's organization,
-- for those who choose the policy.
CREATE FUNCTION becomuna_auth.class_completion_policy_options(p_class uuid)
RETURNS TABLE (
  policy_id uuid,
  code text,
  revision integer,
  requires_course_completion boolean,
  minimum_verified_minutes integer,
  requires_final_grade boolean
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT ON (v.code) v.id, v.code, v.revision, v.requires_course_completion,
    v.minimum_verified_minutes, v.rules @> '{"requiresFinalGrade": true}'::jsonb
  FROM classes c JOIN deployments d ON d.id = c.deployment_id
  JOIN operations o ON o.id = d.operation_id
  JOIN completion_policy_versions v ON v.owner_id = o.operator_id AND v.state = 'published'
  WHERE c.id = p_class AND becomuna_auth.class_completion_authority(p_class) = 'manage'
  ORDER BY v.code, v.revision DESC LIMIT 100
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_completion_policy_options(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_completion_policy_options(uuid) TO becomuna_app;

-- True while a certificate or badge that rests on a completion of this
-- enrollment is current: not revoked and not replaced.
CREATE FUNCTION becomuna_auth.class_completion_award_active(p_class_enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM class_outcomes o
    JOIN credential_outcome_evidence e ON e.outcome_id = o.id
    JOIN credential_issuances i ON i.id = e.issuance_id
    WHERE o.class_enrollment_id = p_class_enrollment AND o.kind = 'completion' AND i.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM credential_issuances n WHERE n.supersedes_id = i.id))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_completion_award_active(uuid) FROM PUBLIC, becomuna_app;

-- Current and completed learners with their evidence. A teacher sees only the
-- learners on their roster, which needs read_learner for each of them.
CREATE FUNCTION becomuna_auth.class_completion_learners(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  class_enrollment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  state text,
  activity_count integer,
  completed_activity_count integer,
  verified_minutes numeric,
  final_grade_recorded boolean,
  missing text[],
  outcome_id uuid,
  completed_at timestamptz,
  award_active boolean,
  reversed_at timestamptz,
  reversal_reason text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH access AS MATERIALIZED (
    SELECT becomuna_auth.class_completion_authority(p_class) AS authority,
      becomuna_auth.current_class_completion_policy(p_class) AS policy
  ),
  page AS (
    SELECT ce.* FROM class_enrollments ce, access a
    WHERE ce.class_id = p_class AND ce.state IN ('active', 'completed')
      AND (p_after IS NULL OR ce.id > p_after)
      AND (a.authority = 'manage' OR (a.authority = 'record' AND becomuna_auth.effective_grant(
        ce.person_id, ce.operation_id, ce.deployment_id, ce.class_id, 'read_learner')))
    ORDER BY ce.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101))
  )
  SELECT ce.id, ce.person_id, p.given_name, p.family_name, ce.state,
    e.activity_count, e.completed_activity_count, e.verified_minutes, e.final_grade_recorded, e.missing,
    o.id, o.decided_at, becomuna_auth.class_completion_award_active(ce.id),
    r.reversed_at, CASE WHEN a.authority = 'manage' THEN r.reason END
  FROM page ce CROSS JOIN access a JOIN persons p ON p.id = ce.person_id
  LEFT JOIN LATERAL becomuna_auth.class_completion_evidence(ce.id, a.policy) e ON true
  LEFT JOIN class_outcomes o ON o.class_enrollment_id = ce.id AND o.kind = 'completion' AND o.is_current
  LEFT JOIN LATERAL (
    SELECT x.reversed_at, x.reason FROM class_completion_reversals x
    WHERE x.class_enrollment_id = ce.id AND o.id IS NULL ORDER BY x.reversed_at DESC LIMIT 1
  ) r ON true
  ORDER BY ce.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_completion_learners(uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_completion_learners(uuid, integer, uuid) TO becomuna_app;

-- Unchanged but for its authority: administrators choose the policy too.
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
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF becomuna_auth.class_completion_authority(cls.id) IS DISTINCT FROM 'manage' THEN
    RAISE EXCEPTION 'completion adoption not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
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

-- Same signature and receipt. Teachers may call it, and the evidence is checked
-- in full by class_completion_evidence.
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
  authority text;
  gaps text[];
  prior_outcome_id uuid;
BEGIN
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL THEN
    RAISE EXCEPTION 'completion not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  authority := becomuna_auth.class_completion_authority(ce.class_id);
  IF authority IS NULL OR actor_id = ce.person_id OR (authority = 'record' AND NOT becomuna_auth.effective_grant(
      ce.person_id, ce.operation_id, ce.deployment_id, ce.class_id, 'read_learner')) THEN
    RAISE EXCEPTION 'completion not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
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
  -- Result details can satisfy competency requirements, so only those who
  -- manage completion may send them, or decide again on a completed learner.
  IF authority = 'record' AND COALESCE(p_result, '{}'::jsonb) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'completion not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF ce.state <> 'active' AND NOT (ce.state = 'completed' AND authority = 'manage') THEN
    RAISE EXCEPTION 'completion needs an active enrollment' USING ERRCODE = 'check_violation';
  END IF;
  SELECT e.missing INTO gaps FROM becomuna_auth.class_completion_evidence(ce.id, p_policy) e;
  IF 'verified_time' = ANY(gaps) THEN
    RAISE EXCEPTION 'verified learning time requirement unmet' USING ERRCODE = 'check_violation';
  ELSIF 'activities' = ANY(gaps) THEN
    RAISE EXCEPTION 'course completion evidence unmet' USING ERRCODE = 'check_violation';
  ELSIF 'final_grade' = ANY(gaps) THEN
    RAISE EXCEPTION 'completion final grade unmet' USING ERRCODE = 'check_violation';
  END IF;
  -- The last decision, current or undone: each one follows the one before.
  SELECT outcome.id INTO prior_outcome_id
  FROM class_outcomes AS outcome
  WHERE outcome.class_enrollment_id = p_class_enrollment
    AND outcome.kind = 'completion'
    AND NOT EXISTS (SELECT 1 FROM class_outcomes AS later WHERE later.supersedes_id = outcome.id);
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

-- Undoes the current completion and reopens the enrollment as it was.
CREATE FUNCTION becomuna_auth.reverse_class_completion(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_outcome uuid, p_reversal uuid, p_reason text
) RETURNS TABLE (reversal_id uuid, class_enrollment_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  existing class_completion_reversals%ROWTYPE;
  v_reason text := btrim(coalesce(p_reason, ''));
  prior_end timestamptz;
BEGIN
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF ce.id IS NULL OR actor_id = ce.person_id
    OR becomuna_auth.class_completion_authority(ce.class_id) IS DISTINCT FROM 'manage' THEN
    RAISE EXCEPTION 'completion reversal not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_completion_reversals r WHERE r.id = p_reversal;
  IF FOUND THEN
    IF existing.outcome_id IS DISTINCT FROM p_outcome OR existing.actor_id IS DISTINCT FROM actor_id
      OR existing.reason IS DISTINCT FROM v_reason THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, ce.id, ce.state;
    RETURN;
  END IF;
  IF char_length(v_reason) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'completion reversal reason required' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM class_outcomes o
  WHERE o.id = p_outcome AND o.class_enrollment_id = ce.id AND o.kind = 'completion' AND o.is_current
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'completion revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  IF becomuna_auth.class_completion_award_active(ce.id) THEN
    RAISE EXCEPTION 'completion award must be revoked first' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM funding_claim_evidence f JOIN class_outcomes o ON o.id = f.outcome_id
      WHERE o.class_enrollment_id = ce.id AND o.kind = 'completion')
    OR EXISTS (SELECT 1 FROM class_repeat_authorizations a JOIN class_outcomes o ON o.id = a.prior_outcome_id
      WHERE o.class_enrollment_id = ce.id AND o.kind = 'completion') THEN
    RAISE EXCEPTION 'completion is already relied on' USING ERRCODE = 'check_violation';
  END IF;
  -- Requirements this completion met are open again, and so are the conditions
  -- it met on an offer nobody has answered yet.
  WITH reopened AS (
    UPDATE learner_requirement_assignments a SET state = 'assigned', outcome_id = NULL
    WHERE a.outcome_id = p_outcome AND a.state = 'satisfied'
    RETURNING a.requirement_id
  )
  UPDATE admission_offer_conditions c SET state = 'open', satisfied_at = NULL
  FROM reopened, admission_offers ao, admission_decisions ad, applications app
  WHERE c.learning_requirement_id = reopened.requirement_id AND c.state = 'satisfied'
    AND ao.id = c.offer_id AND ao.state = 'pending'
    AND ad.id = ao.decision_id AND app.id = ad.application_id AND app.person_id = ce.person_id;
  UPDATE class_outcomes o SET is_current = false WHERE o.id = p_outcome;
  INSERT INTO class_completion_reversals(id, outcome_id, class_enrollment_id, actor_id, reason, reversed_at)
  VALUES (p_reversal, p_outcome, ce.id, actor_id, v_reason, clock_timestamp());
  IF ce.state = 'completed' THEN
    SELECT h.ends_at INTO prior_end FROM enrollment_lifecycle_events h
    WHERE h.class_enrollment_id = ce.id AND h.state = 'active' ORDER BY h.revision DESC LIMIT 1;
    UPDATE class_enrollments e SET state = 'active', ends_at = prior_end WHERE e.id = ce.id;
  END IF;
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor_id, 'class_completion.reverse', 'class_outcome', p_outcome, clock_timestamp(),
    jsonb_build_object('reversalId', p_reversal), p_session);
  RETURN QUERY SELECT p_reversal, e.id, e.state FROM class_enrollments e WHERE e.id = ce.id;
END $command$;
REVOKE ALL ON FUNCTION becomuna_auth.reverse_class_completion(uuid, text, uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reverse_class_completion(uuid, text, uuid, uuid, uuid, text) TO becomuna_app;

-- Unchanged but for the two completion permissions, so a role assigned in a new
-- database holds what the insert above gives the roles that exist now.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'record_completion');
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $function$;
