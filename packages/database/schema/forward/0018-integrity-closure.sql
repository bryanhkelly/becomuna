-- Integrity closure after Phase 03 baseline:
-- transfer consent binding, completion adoption/evidence, funding settlement uniqueness,
-- enrollment consent revocation with immutable lineage.

-- One non-reversed disbursement per funding claim.
CREATE UNIQUE INDEX IF NOT EXISTS funding_disbursements_one_active_claim
  ON funding_disbursements (claim_id)
  WHERE claim_id IS NOT NULL AND state <> 'reversed';

CREATE OR REPLACE FUNCTION becomuna_auth.require_enrollment_consent(
  p_actor uuid, p_person uuid, p_class uuid, p_purpose text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  prior class_enrollments%ROWTYPE;
  consent_row consents%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open'
    AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR win.consent_digest IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_purpose = 'transfer' THEN
    SELECT * INTO prior FROM class_enrollments
    WHERE person_id = p_person AND deployment_id = dep.id AND state = 'active'
    ORDER BY created_at DESC LIMIT 1;
    IF prior.consent_id IS NOT NULL THEN
      SELECT * INTO consent_row FROM consents WHERE id = prior.consent_id;
      IF consent_row.id IS NOT NULL
         AND consent_row.is_current
         AND consent_row.decision = 'granted'
         AND consent_row.subject_id = p_person
         AND consent_row.policy_revision = win.consent_digest
         AND (consent_row.expires_at IS NULL OR consent_row.expires_at > now()) THEN
        IF consent_row.actor_id IS DISTINCT FROM p_actor
           AND NOT becomuna_auth.enrollment_actor_may_represent(
             p_actor, p_person, dep.operation_id, dep.id, cls.id
           ) THEN
          RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN prior.consent_id;
      END IF;
    END IF;
  END IF;
  SELECT c.* INTO consent_row
  FROM consents c
  JOIN consent_scopes s ON s.id = c.consent_scope_id
  WHERE c.subject_id = p_person
    AND c.is_current
    AND c.decision = 'granted'
    AND c.purpose = 'class_enrollment'
    AND c.policy_revision = win.consent_digest
    AND s.controller_id = op.operator_id
    AND s.purpose = 'class_enrollment'
    AND s.policy_version = win.consent_version
    AND (c.expires_at IS NULL OR c.expires_at > now())
  ORDER BY c.recorded_at DESC
  LIMIT 1;
  IF consent_row.id IS NULL THEN
    RAISE EXCEPTION 'enrollment consent required' USING ERRCODE = 'check_violation';
  END IF;
  IF consent_row.actor_id IS DISTINCT FROM p_actor
     AND NOT becomuna_auth.enrollment_actor_may_represent(
       p_actor, p_person, dep.operation_id, dep.id, cls.id
     ) THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN consent_row.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_enrollment_consent(uuid,uuid,uuid,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_enrollment_consent(
  p_session uuid, p_digest text, p_prior uuid, p_consent uuid
) RETURNS TABLE (
  consent_id uuid, prior_consent_id uuid, subject_id uuid, decision text, is_current boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  prior consents%ROWTYPE;
  existing consents%ROWTYPE;
  scope consent_scopes%ROWTYPE;
  allowed boolean := false;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO prior FROM consents WHERE id = p_prior FOR UPDATE;
  IF prior.id IS NULL OR NOT prior.is_current OR prior.decision <> 'granted' THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO scope FROM consent_scopes WHERE id = prior.consent_scope_id;
  IF actor_id = prior.subject_id OR actor_id = prior.actor_id THEN
    allowed := true;
  ELSIF EXISTS (
    SELECT 1 FROM guardian_authorities authority
    WHERE authority.guardian_id = actor_id
      AND authority.dependent_id = prior.subject_id
      AND authority.revoked_at IS NULL
      AND authority.valid_from <= now()
      AND (authority.valid_to IS NULL OR authority.valid_to > now())
      AND authority.scope @> '{"enrollment":true}'::jsonb
  ) THEN
    allowed := true;
  ELSIF becomuna_auth.actor_has_organization_permission(scope.controller_id, 'write_enrollment')
     OR becomuna_auth.actor_has_organization_permission(scope.controller_id, 'manage_organization') THEN
    allowed := true;
  END IF;
  IF NOT allowed THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM consents WHERE id = p_consent;
  IF FOUND THEN
    IF existing.supersedes_id IS DISTINCT FROM p_prior
       OR existing.decision IS DISTINCT FROM 'revoked'
       OR existing.subject_id IS DISTINCT FROM prior.subject_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.id, existing.supersedes_id, existing.subject_id, existing.decision, existing.is_current;
    RETURN;
  END IF;
  UPDATE consents SET is_current = false WHERE id = p_prior AND is_current;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at,
    is_current, supersedes_id, expires_at, consent_scope_id
  ) VALUES (
    p_consent, prior.subject_id, actor_id, prior.purpose, prior.policy_revision, 'revoked',
    now(), true, prior.id, NULL, prior.consent_scope_id
  );
  RETURN QUERY SELECT p_consent, prior.id, prior.subject_id, 'revoked'::text, true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_enrollment_consent(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_enrollment_consent(uuid,text,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(
  p_session uuid, p_digest text, p_prior uuid, p_target uuid, p_new uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  prior class_enrollments%ROWTYPE;
  target classes%ROWTYPE;
  parent enrollments%ROWTYPE;
  operator uuid;
  operation_ref uuid;
  covered boolean := false;
  bound_consent_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM c.id FROM classes c
  WHERE c.id IN (p_target, (SELECT class_id FROM class_enrollments WHERE id = p_prior))
  ORDER BY c.id FOR UPDATE;
  SELECT * INTO prior FROM class_enrollments WHERE id = p_prior FOR UPDATE;
  SELECT * INTO target FROM classes WHERE id = p_target;
  IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id <> prior.deployment_id THEN
    RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT operator_id INTO operator FROM operations WHERE id = prior.operation_id AND status = 'active';
  IF operator IS NOT NULL THEN
    BEGIN
      operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', prior.operation_id);
      covered := becomuna_auth.actor_covers(operation_ref, 'write_enrollment');
    EXCEPTION WHEN insufficient_privilege THEN
      covered := false;
    END;
  END IF;
  IF NOT covered
     AND NOT becomuna_auth.has_role_permission(
       prior.operation_id, prior.deployment_id, target.id, 'write_enrollment'
     )
     AND NOT becomuna_auth.effective_grant(
       prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment'
     ) THEN
    RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM class_enrollments
    WHERE id = p_new AND previous_id = prior.id AND class_id = target.id AND person_id = prior.person_id
  ) THEN
    RETURN p_new;
  END IF;
  SELECT * INTO parent FROM enrollments WHERE id = prior.enrollment_id FOR SHARE;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, prior.person_id, target.id, prior.credit_mode, parent.admission_offer_id, NULL, NULL, 'transfer'
  );
  PERFORM id FROM classes WHERE id IN (prior.class_id, target.id) ORDER BY id FOR UPDATE;
  SELECT * INTO target FROM classes WHERE id = p_target;
  SELECT * INTO parent FROM enrollments WHERE id = prior.enrollment_id FOR SHARE;
  IF prior.state <> 'active' OR prior.class_id = target.id OR target.state <> 'active'
     OR (target.ends_at IS NOT NULL AND target.ends_at <= now())
     OR parent.state <> 'active'
     OR (parent.ends_at IS NOT NULL AND parent.ends_at <= now())
     OR prior.starts_at >= now() THEN
    RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  bound_consent_id := becomuna_auth.require_enrollment_consent(
    actor_id, prior.person_id, target.id, 'transfer'
  );
  UPDATE class_enrollments SET state = 'transferred', ends_at = now() WHERE id = prior.id;
  INSERT INTO class_enrollments(
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
    previous_id, deployment_id, operation_id, consent_id
  ) VALUES (
    p_new, target.id, parent.id, prior.person_id, 'active', prior.credit_mode, now(),
    prior.id, prior.deployment_id, prior.operation_id, bound_consent_id
  );
  RETURN p_new;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.transfer_class(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.transfer_class(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_class_completion_policy(
  p_session uuid, p_digest text, p_adoption uuid, p_class uuid, p_policy uuid, p_valid_from timestamptz
) RETURNS TABLE(adoption_id uuid, class_id uuid, policy_id uuid, valid_from timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  policy completion_policy_versions%ROWTYPE;
  existing class_completion_policies%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR SHARE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR dep.id IS NULL THEN
    RAISE EXCEPTION 'completion adoption not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment'
  );
  SELECT * INTO policy FROM completion_policy_versions WHERE id = p_policy FOR SHARE;
  IF policy.id IS NULL OR policy.state <> 'published' THEN
    RAISE EXCEPTION 'completion policy unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM class_completion_policies WHERE id = p_adoption;
  IF FOUND THEN
    IF existing.class_id IS DISTINCT FROM p_class
       OR existing.policy_version_id IS DISTINCT FROM p_policy THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_id, existing.policy_version_id, existing.valid_from;
    RETURN;
  END IF;
  UPDATE class_completion_policies
  SET valid_to = COALESCE(valid_to, p_valid_from)
  WHERE class_id = p_class
    AND valid_from <= p_valid_from
    AND (valid_to IS NULL OR valid_to > p_valid_from)
    AND policy_version_id IS DISTINCT FROM p_policy;
  INSERT INTO class_completion_policies(id, class_id, policy_version_id, valid_from, valid_to)
  VALUES (p_adoption, p_class, p_policy, p_valid_from, NULL);
  RETURN QUERY SELECT p_adoption, p_class, p_policy, p_valid_from;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.adopt_class_completion_policy(uuid,text,uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.adopt_class_completion_policy(uuid,text,uuid,uuid,uuid,timestamptz) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_class_completion(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_outcome uuid,
  p_policy uuid, p_result jsonb
) RETURNS TABLE(outcome_id uuid, class_enrollment_id uuid, kind text, policy_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
  SELECT * INTO existing FROM class_outcomes WHERE id = p_outcome;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM p_class_enrollment
       OR existing.completion_policy_version_id IS DISTINCT FROM p_policy THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.kind,
      existing.completion_policy_version_id;
    RETURN;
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
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_class_completion(uuid,text,uuid,uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_class_completion(uuid,text,uuid,uuid,uuid,jsonb) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.reconcile_funding_disbursement(
  p_session uuid, p_digest text, p_claim uuid, p_disbursement uuid,
  p_amount numeric, p_reference text
) RETURNS TABLE(disbursement_id uuid, claim_id uuid, state text, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  claim funding_claims%ROWTYPE;
  award funding_awards%ROWTYPE;
  existing funding_disbursements%ROWTYPE;
  peer funding_disbursements%ROWTYPE;
BEGIN
  SELECT * INTO claim FROM funding_claims WHERE id = p_claim FOR UPDATE;
  SELECT * INTO award FROM funding_awards WHERE id = claim.award_id;
  actor_id := becomuna_auth.require_finance_actor(
    p_session, p_digest,
    (SELECT sponsor_id FROM funding_programs WHERE id = award.program_id)
  );
  IF claim.id IS NULL OR claim.state NOT IN ('submitted', 'approved')
     OR p_amount IS DISTINCT FROM claim.amount THEN
    RAISE EXCEPTION 'funding disbursement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM funding_disbursements WHERE id = p_disbursement;
  IF FOUND THEN
    IF existing.claim_id IS DISTINCT FROM p_claim
       OR existing.amount IS DISTINCT FROM p_amount
       OR existing.reference IS DISTINCT FROM btrim(p_reference) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.claim_id, existing.state, existing.amount;
    RETURN;
  END IF;
  SELECT * INTO peer FROM funding_disbursements
  WHERE claim_id = p_claim AND state <> 'reversed'
  FOR UPDATE;
  IF peer.id IS NOT NULL THEN
    RAISE EXCEPTION 'funding claim already settled' USING ERRCODE = 'unique_violation';
  END IF;
  UPDATE funding_claims AS fc
  SET state = 'approved'
  WHERE fc.id = p_claim AND fc.state = 'submitted';
  INSERT INTO funding_disbursements(
    id, award_id, claim_id, amount, reference, received_at, state, currency
  ) VALUES (
    p_disbursement, award.id, p_claim, p_amount, btrim(p_reference), now(), 'received',
    award.currency
  );
  RETURN QUERY SELECT p_disbursement, p_claim, 'received'::text, p_amount;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reconcile_funding_disbursement(uuid,text,uuid,uuid,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reconcile_funding_disbursement(uuid,text,uuid,uuid,numeric,text) TO becomuna_app;
