-- Phase 02 functional closure: enrollment consent, funding, marketplace,
-- subscription/license, and class completion policy commands.
-- Applied only after 0015. Does not rewrite 0001-0015 artifacts.

ALTER TABLE registration_windows
  ADD COLUMN IF NOT EXISTS consent_version text,
  ADD COLUMN IF NOT EXISTS consent_text text,
  ADD COLUMN IF NOT EXISTS consent_digest text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'registration_windows'::regclass
      AND conname = 'registration_windows_consent_pair'
  ) THEN
    ALTER TABLE registration_windows
      ADD CONSTRAINT registration_windows_consent_pair CHECK (
        (consent_version IS NULL AND consent_text IS NULL AND consent_digest IS NULL)
        OR (
          consent_version IS NOT NULL AND btrim(consent_version) <> ''
          AND consent_text IS NOT NULL AND char_length(btrim(consent_text)) >= 25
          AND consent_digest IS NOT NULL AND consent_digest ~ '^[a-f0-9]{64}$'
        )
      );
  END IF;
END $$;

ALTER TABLE class_enrollments
  ADD COLUMN IF NOT EXISTS consent_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'class_enrollments'::regclass
      AND conname = 'class_enrollments_consent_id_fkey'
  ) THEN
    ALTER TABLE class_enrollments
      ADD CONSTRAINT class_enrollments_consent_id_fkey
      FOREIGN KEY (consent_id) REFERENCES consents(id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_registration_consent_policy(
  p_session uuid, p_digest text, p_class uuid, p_window uuid,
  p_version text, p_text text, p_policy_digest text, p_command uuid
) RETURNS TABLE(
  window_id uuid, class_id uuid, consent_version text, consent_digest text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  request_data jsonb;
  saved jsonb;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'registration not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment'
  );
  IF btrim(p_version) = '' OR char_length(btrim(p_text)) < 25
     OR p_policy_digest IS NULL OR p_policy_digest !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'consent policy is invalid' USING ERRCODE = 'check_violation';
  END IF;
  request_data := jsonb_build_object(
    'classId', p_class, 'windowId', p_window,
    'consentVersion', btrim(p_version), 'consentDigest', p_policy_digest
  );
  SELECT a.details->'result' INTO saved FROM audit_events a WHERE a.id = p_command;
  IF FOUND THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'publish_registration_consent', request_data);
    RETURN QUERY SELECT
      (saved->>'windowId')::uuid, p_class, saved->>'consentVersion', saved->>'consentDigest';
    RETURN;
  END IF;
  SELECT * INTO win FROM registration_windows WHERE id = p_window FOR UPDATE;
  IF win.id IS NULL OR win.class_id IS DISTINCT FROM cls.id OR win.deployment_id IS DISTINCT FROM dep.id THEN
    RAISE EXCEPTION 'registration window not found' USING ERRCODE = 'check_violation';
  END IF;
  IF win.consent_digest IS NOT NULL
     AND (win.consent_version, win.consent_text, win.consent_digest)
         IS DISTINCT FROM (btrim(p_version), btrim(p_text), p_policy_digest) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  UPDATE registration_windows
  SET consent_version = btrim(p_version),
      consent_text = btrim(p_text),
      consent_digest = p_policy_digest
  WHERE id = p_window;
  PERFORM becomuna_auth.record_program_receipt(
    p_command, p_session, 'publish_registration_consent', request_data,
    jsonb_build_object(
      'windowId', p_window, 'consentVersion', btrim(p_version), 'consentDigest', p_policy_digest
    )
  );
  RETURN QUERY SELECT p_window, cls.id, btrim(p_version), p_policy_digest;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_registration_consent_policy(uuid,text,uuid,uuid,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_registration_consent_policy(uuid,text,uuid,uuid,text,text,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_enrollment_consent(
  p_session uuid, p_digest text, p_person uuid, p_class uuid,
  p_consent uuid, p_scope uuid, p_version text, p_policy_digest text,
  p_accepted boolean
) RETURNS TABLE(
  consent_id uuid, consent_scope_id uuid, subject_id uuid, actor_id uuid,
  policy_revision text, decision text, recorded_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing consents%ROWTYPE;
  scope consent_scopes%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR op.id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(
       actor_id, p_person, dep.operation_id, dep.id, cls.id
     ) THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_accepted IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'current terms must be accepted' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open'
    AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR win.consent_digest IS NULL THEN
    RAISE EXCEPTION 'enrollment consent policy is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF btrim(p_version) IS DISTINCT FROM win.consent_version
     OR p_policy_digest IS DISTINCT FROM win.consent_digest THEN
    RAISE EXCEPTION 'consent policy does not match' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM consents WHERE id = p_consent;
  IF FOUND THEN
    IF existing.subject_id IS DISTINCT FROM p_person
       OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.purpose IS DISTINCT FROM 'class_enrollment'
       OR existing.policy_revision IS DISTINCT FROM p_policy_digest
       OR existing.decision IS DISTINCT FROM 'granted'
       OR existing.consent_scope_id IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.consent_scope_id, existing.subject_id,
      existing.actor_id, existing.policy_revision, existing.decision, existing.recorded_at;
    RETURN;
  END IF;
  SELECT * INTO scope FROM consent_scopes WHERE id = p_scope;
  IF FOUND THEN
    IF scope.controller_id IS DISTINCT FROM op.operator_id
       OR scope.purpose IS DISTINCT FROM 'class_enrollment'
       OR scope.policy_version IS DISTINCT FROM win.consent_version THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO consent_scopes(id, controller_id, purpose, policy_version)
    VALUES (p_scope, op.operator_id, 'class_enrollment', win.consent_version);
  END IF;
  UPDATE consents SET is_current = false
  WHERE subject_id = p_person AND consent_scope_id = p_scope AND is_current;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision,
    recorded_at, is_current, consent_scope_id
  ) VALUES (
    p_consent, p_person, actor_id, 'class_enrollment', p_policy_digest, 'granted',
    now(), true, p_scope
  );
  RETURN QUERY SELECT p_consent, p_scope, p_person, actor_id, p_policy_digest,
    'granted'::text, now();
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.accept_enrollment_consent(uuid,text,uuid,uuid,uuid,uuid,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_enrollment_consent(uuid,text,uuid,uuid,uuid,uuid,text,text,boolean) TO becomuna_app;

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
      IF consent_row.policy_revision = win.consent_digest
         AND consent_row.decision = 'granted'
         AND consent_row.subject_id = p_person THEN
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

DROP FUNCTION IF EXISTS becomuna_auth.enroll_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid);
CREATE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
  consent_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object(
    'person', p_person, 'class', p_class, 'enrollment', p_enrollment,
    'credit', p_credit_mode, 'offer', p_offer, 'repeat', p_repeat
  );
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(
    actor_id, p_person, dep.operation_id, dep.id, cls.id
  ) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person
       OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment, 'enroll_class', request_data);
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id,
      existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  consent_id := becomuna_auth.require_enrollment_consent(actor_id, p_person, cls.id, 'enroll');
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person, dep.id, p_enrollment, p_offer);
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
    previous_id, deployment_id, operation_id, consent_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(),
    prior_id, dep.id, dep.operation_id, consent_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(
    p_class_enrollment, p_session, 'enroll_class', request_data, '{}'::jsonb
  );
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enroll_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.enroll_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
  prior_id uuid;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
  consent_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object(
    'person', p_person, 'reservation', p_reservation, 'enrollment', p_enrollment,
    'credit', p_credit_mode, 'offer', p_offer, 'repeat', p_repeat
  );
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  PERFORM id FROM classes WHERE id = win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation FOR UPDATE;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(
       actor_id, p_person, dep.operation_id, dep.id, win.class_id
     ) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state = 'consumed' THEN
    SELECT * INTO existing FROM class_enrollments WHERE id = hold.class_enrollment_id;
    IF existing.id IS DISTINCT FROM p_class_enrollment OR existing.person_id IS DISTINCT FROM p_person
       OR existing.credit_mode IS DISTINCT FROM p_credit_mode THEN
      RAISE EXCEPTION 'reservation already consumed' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment, 'claim_reserved_seat', request_data);
    RETURN QUERY SELECT existing.id, existing.enrollment_id, 'consumed'::text, existing.credit_mode;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) eligible;
  consent_id := becomuna_auth.require_enrollment_consent(actor_id, p_person, win.class_id, 'enroll');
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person, dep.id, p_enrollment, p_offer);
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  UPDATE class_enrollments
  SET previous_id = COALESCE(prior_id, previous_id), consent_id = consent_id
  WHERE id = claimed;
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(
    p_class_enrollment, p_session, 'claim_reserved_seat', request_data, '{}'::jsonb
  );
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.claim_reserved_seat(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_reserved_seat(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid) TO becomuna_app;

-- Funding lifecycle
CREATE OR REPLACE FUNCTION becomuna_auth.publish_funding_opportunity(
  p_session uuid, p_digest text, p_sponsor uuid, p_program uuid, p_version uuid,
  p_opportunity uuid, p_reference text, p_title text, p_amount numeric, p_currency text
) RETURNS TABLE(opportunity_id uuid, program_version_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing funding_opportunities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_finance_actor(p_session, p_digest, p_sponsor);
  IF p_amount IS NULL OR p_amount <= 0 OR p_currency IS NULL OR btrim(p_reference) = '' THEN
    RAISE EXCEPTION 'funding opportunity is invalid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO funding_programs(id, sponsor_id, title, eligibility, state)
  VALUES (p_program, p_sponsor, p_title, '{}'::jsonb, 'active')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO funding_program_versions(
    id, program_id, revision, eligibility_policy, terms, state, published_at
  ) VALUES (
    p_version, p_program, 1, '{}'::jsonb,
    jsonb_build_object('amount', p_amount, 'currency', p_currency),
    'published', now()
  ) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO existing FROM funding_opportunities WHERE id = p_opportunity;
  IF FOUND THEN
    IF existing.program_id IS DISTINCT FROM p_program
       OR existing.funder_id IS DISTINCT FROM p_sponsor
       OR existing.reference IS DISTINCT FROM btrim(p_reference) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.program_version_id, existing.state;
    RETURN;
  END IF;
  INSERT INTO funding_opportunities(
    id, program_id, funder_id, reference, title, state, program_version_id
  ) VALUES (
    p_opportunity, p_program, p_sponsor, btrim(p_reference), p_title, 'open', p_version
  );
  RETURN QUERY SELECT p_opportunity, p_version, 'open'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_funding_opportunity(uuid,text,uuid,uuid,uuid,uuid,text,text,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_funding_opportunity(uuid,text,uuid,uuid,uuid,uuid,text,text,numeric,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_funding_application(
  p_session uuid, p_digest text, p_opportunity uuid, p_application uuid,
  p_applicant uuid, p_amount numeric, p_currency text
) RETURNS TABLE(application_id uuid, opportunity_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; opp funding_opportunities%ROWTYPE; existing funding_applications%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO opp FROM funding_opportunities WHERE id = p_opportunity FOR SHARE;
  IF opp.id IS NULL OR opp.state <> 'open' THEN
    RAISE EXCEPTION 'funding opportunity unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = p_applicant AND status = 'active') THEN
    RAISE EXCEPTION 'funding applicant organization unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (
    becomuna_auth.actor_has_organization_permission(p_applicant, 'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_applicant, 'write_finance')
    OR EXISTS (
      SELECT 1 FROM operations operation
      WHERE operation.operator_id = p_applicant
        AND becomuna_auth.has_role_permission(
          operation.id, NULL, NULL, 'write_finance'
        )
    )
  ) THEN
    RAISE EXCEPTION 'funding application not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM funding_applications WHERE id = p_application;
  IF FOUND THEN
    IF existing.opportunity_id IS DISTINCT FROM p_opportunity
       OR existing.applicant_id IS DISTINCT FROM p_applicant
       OR existing.amount IS DISTINCT FROM p_amount
       OR existing.currency IS DISTINCT FROM p_currency THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.opportunity_id, existing.state;
    RETURN;
  END IF;
  INSERT INTO funding_applications(
    id, opportunity_id, applicant_id, amount, currency, state, submitted_at
  ) VALUES (
    p_application, p_opportunity, p_applicant, p_amount, p_currency, 'submitted', now()
  );
  RETURN QUERY SELECT p_application, p_opportunity, 'submitted'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_funding_application(uuid,text,uuid,uuid,uuid,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_funding_application(uuid,text,uuid,uuid,uuid,numeric,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.award_funding_application(
  p_session uuid, p_digest text, p_application uuid, p_award uuid,
  p_allocation uuid, p_deployment uuid, p_amount numeric, p_benefit uuid,
  p_learner uuid, p_quantity numeric, p_unit text
) RETURNS TABLE(award_id uuid, allocation_id uuid, benefit_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  app funding_applications%ROWTYPE;
  opp funding_opportunities%ROWTYPE;
  prog funding_programs%ROWTYPE;
  dep deployments%ROWTYPE;
  existing funding_awards%ROWTYPE;
BEGIN
  SELECT * INTO app FROM funding_applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO opp FROM funding_opportunities WHERE id = app.opportunity_id;
  SELECT * INTO prog FROM funding_programs WHERE id = opp.program_id;
  actor_id := becomuna_auth.require_finance_actor(p_session, p_digest, prog.sponsor_id);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment FOR SHARE;
  IF app.id IS NULL OR app.state NOT IN ('submitted', 'approved') OR opp.state <> 'open'
     OR dep.id IS NULL OR p_amount <= 0 OR p_amount > app.amount THEN
    RAISE EXCEPTION 'funding award is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM funding_awards WHERE id = p_award;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
       OR existing.amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, p_allocation, p_benefit, existing.state;
    RETURN;
  END IF;
  UPDATE funding_applications SET state = 'approved' WHERE id = p_application;
  INSERT INTO funding_awards(
    id, program_id, recipient_id, amount, currency, terms, valid_from, state,
    application_id, program_version_id
  ) VALUES (
    p_award, prog.id, app.applicant_id, p_amount, app.currency, '{}'::jsonb, now(), 'active',
    p_application, opp.program_version_id
  );
  INSERT INTO funding_allocations(id, award_id, deployment_id, amount)
  VALUES (p_allocation, p_award, p_deployment, p_amount);
  INSERT INTO learner_benefits(
    id, person_id, award_id, unit, currency, authorized_quantity, valid_from
  ) VALUES (
    p_benefit, p_learner, p_award, p_unit,
    CASE WHEN p_unit = 'money' THEN app.currency ELSE NULL END,
    p_quantity, now()
  );
  RETURN QUERY SELECT p_award, p_allocation, p_benefit, 'active'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.award_funding_application(uuid,text,uuid,uuid,uuid,uuid,numeric,uuid,uuid,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.award_funding_application(uuid,text,uuid,uuid,uuid,uuid,numeric,uuid,uuid,numeric,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_funding_claim(
  p_session uuid, p_digest text, p_allocation uuid, p_claim uuid, p_amount numeric,
  p_budget uuid, p_request uuid
) RETURNS TABLE(claim_id uuid, allocation_id uuid, state text, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  alloc funding_allocations%ROWTYPE;
  award funding_awards%ROWTYPE;
  existing funding_claims%ROWTYPE;
BEGIN
  SELECT * INTO alloc FROM funding_allocations WHERE id = p_allocation FOR UPDATE;
  SELECT * INTO award FROM funding_awards WHERE id = alloc.award_id FOR UPDATE;
  actor_id := becomuna_auth.require_finance_actor(
    p_session, p_digest,
    (SELECT sponsor_id FROM funding_programs WHERE id = award.program_id)
  );
  IF alloc.id IS NULL OR award.state <> 'active' OR p_amount <= 0 OR p_amount > alloc.amount THEN
    RAISE EXCEPTION 'funding claim is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM funding_claims WHERE id = p_claim;
  IF FOUND THEN
    IF existing.allocation_id IS DISTINCT FROM p_allocation
       OR existing.amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.allocation_id, existing.state, existing.amount;
    RETURN;
  END IF;
  INSERT INTO funding_budget_versions(id, award_id, revision, state, approved_by)
  VALUES (p_budget, award.id, 1, 'approved', actor_id)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO funding_claims(
    id, allocation_id, amount, state, submitted_at, award_id, deployment_id,
    currency, budget_version_id
  ) VALUES (
    p_claim, p_allocation, p_amount, 'submitted', now(), award.id, alloc.deployment_id,
    award.currency, p_budget
  );
  RETURN QUERY SELECT p_claim, p_allocation, 'submitted'::text, p_amount;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_funding_claim(uuid,text,uuid,uuid,numeric,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_funding_claim(uuid,text,uuid,uuid,numeric,uuid,uuid) TO becomuna_app;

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
    IF existing.claim_id IS DISTINCT FROM p_claim OR existing.amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.claim_id, existing.state, existing.amount;
    RETURN;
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

-- Professional marketplace
CREATE OR REPLACE FUNCTION becomuna_auth.request_professional_service(
  p_session uuid, p_digest text, p_request uuid, p_operation uuid, p_deployment uuid,
  p_learner uuid, p_capability uuid, p_summary text
) RETURNS TABLE(request_id uuid, operation_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing professional_service_requests%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, p_deployment, NULL, 'write_enrollment'
  );
  INSERT INTO capabilities(id, code, name)
  VALUES (p_capability, 'phase02_' || replace(p_capability::text, '-', ''), 'Phase 02 capability')
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO existing FROM professional_service_requests WHERE id = p_request;
  IF FOUND THEN
    IF existing.operation_id IS DISTINCT FROM p_operation
       OR existing.learner_id IS DISTINCT FROM p_learner THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.operation_id, existing.state;
    RETURN;
  END IF;
  INSERT INTO professional_service_requests(
    id, operation_id, deployment_id, learner_id, capability_id, requested_by,
    requested_at, request_summary, state
  ) VALUES (
    p_request, p_operation, p_deployment, p_learner, p_capability, actor_id,
    now(), COALESCE(p_summary, ''), 'open'
  );
  RETURN QUERY SELECT p_request, p_operation, 'open'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.request_professional_service(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_professional_service(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.match_professional_engagement(
  p_session uuid, p_digest text, p_request uuid, p_engagement uuid, p_offering uuid,
  p_provider uuid, p_owner uuid, p_terms uuid, p_rate numeric, p_currency text
) RETURNS TABLE(engagement_id uuid, request_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  req professional_service_requests%ROWTYPE;
  existing professional_service_engagements%ROWTYPE;
BEGIN
  SELECT * INTO req FROM professional_service_requests WHERE id = p_request FOR UPDATE;
  IF req.id IS NULL OR req.state <> 'open' THEN
    RAISE EXCEPTION 'professional request unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, req.operation_id, req.deployment_id, NULL, 'write_enrollment'
  );
  INSERT INTO professional_qualifications(id, person_id, issuer, kind, valid_from, state)
  VALUES (p_provider, p_provider, 'synthetic-test', 'certification', now(), 'verified')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO professional_service_offerings(
    id, provider_id, owner_id, capability_id, title, state
  ) VALUES (
    p_offering, p_provider, p_owner, req.capability_id, 'Phase 02 service', 'available'
  ) ON CONFLICT (id) DO NOTHING;
  INSERT INTO professional_compensation_terms(
    id, service_id, payer_id, rate, currency, basis, valid_from
  ) VALUES (
    p_terms, p_offering, p_owner, p_rate, p_currency, 'session', now()
  ) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO existing FROM professional_service_engagements WHERE id = p_engagement;
  IF FOUND THEN
    IF existing.request_id IS DISTINCT FROM p_request
       OR existing.provider_person_id IS DISTINCT FROM p_provider THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.request_id, existing.state;
    RETURN;
  END IF;
  INSERT INTO professional_service_engagements(
    id, service_id, operation_id, provider_person_id, learner_id, requested_by, state, request_id
  ) VALUES (
    p_engagement, p_offering, req.operation_id, p_provider, req.learner_id, actor_id, 'accepted', p_request
  );
  UPDATE professional_service_requests SET state = 'matched' WHERE id = p_request;
  RETURN QUERY SELECT p_engagement, p_request, 'accepted'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.match_professional_engagement(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.match_professional_engagement(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,numeric,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.complete_professional_engagement(
  p_session uuid, p_digest text, p_engagement uuid, p_earning uuid,
  p_quantity numeric, p_amount numeric, p_evidence uuid
) RETURNS TABLE(engagement_id uuid, earning_id uuid, state text, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  eng professional_service_engagements%ROWTYPE;
  terms professional_compensation_terms%ROWTYPE;
  existing professional_service_earnings%ROWTYPE;
BEGIN
  SELECT * INTO eng FROM professional_service_engagements WHERE id = p_engagement FOR UPDATE;
  IF eng.id IS NULL OR eng.state NOT IN ('accepted', 'scheduled', 'delivered') THEN
    RAISE EXCEPTION 'professional engagement unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, eng.operation_id, NULL, NULL, 'write_enrollment'
  );
  SELECT * INTO terms FROM professional_compensation_terms
  WHERE service_id = eng.service_id ORDER BY valid_from DESC LIMIT 1;
  SELECT * INTO existing FROM professional_service_earnings WHERE id = p_earning;
  IF FOUND THEN
    IF existing.engagement_id IS DISTINCT FROM p_engagement
       OR existing.amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT eng.id, existing.id, eng.state, existing.amount;
    RETURN;
  END IF;
  UPDATE professional_service_engagements
  SET state = 'delivered', evidence_id = COALESCE(p_evidence, evidence_id)
  WHERE id = p_engagement;
  UPDATE professional_service_requests SET state = 'fulfilled' WHERE id = eng.request_id;
  INSERT INTO professional_service_earnings(
    id, engagement_id, terms_id, quantity, amount, approved_by
  ) VALUES (
    p_earning, p_engagement, terms.id, p_quantity, p_amount, actor_id
  );
  RETURN QUERY SELECT p_engagement, p_earning, 'delivered'::text, p_amount;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.complete_professional_engagement(uuid,text,uuid,uuid,numeric,numeric,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_professional_engagement(uuid,text,uuid,uuid,numeric,numeric,uuid) TO becomuna_app;

-- Subscriptions and licenses
CREATE OR REPLACE FUNCTION becomuna_auth.issue_subscription(
  p_session uuid, p_digest text, p_subscription uuid, p_price uuid,
  p_payer_person uuid, p_starts timestamptz, p_ends timestamptz
) RETURNS TABLE(subscription_id uuid, state text, ends_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing subscriptions%ROWTYPE; price prices%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO price FROM prices WHERE id = p_price;
  IF price.id IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'subscription terms are invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF actor_id IS DISTINCT FROM p_payer_person THEN
    RAISE EXCEPTION 'subscription not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM subscriptions WHERE id = p_subscription;
  IF FOUND THEN
    IF existing.price_id IS DISTINCT FROM p_price OR existing.payer_person_id IS DISTINCT FROM p_payer_person THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.state, existing.ends_at;
    RETURN;
  END IF;
  INSERT INTO subscriptions(id, payer_person_id, price_id, state, starts_at, ends_at)
  VALUES (p_subscription, p_payer_person, p_price, 'active', p_starts, p_ends);
  RETURN QUERY SELECT p_subscription, 'active'::text, p_ends;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_subscription(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_subscription(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.cancel_subscription(
  p_session uuid, p_digest text, p_subscription uuid
) RETURNS TABLE(subscription_id uuid, state text, ends_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; sub subscriptions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO sub FROM subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.payer_person_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'subscription not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE subscriptions AS s
  SET state = 'cancelled', ends_at = least(s.ends_at, now())
  WHERE s.id = p_subscription AND s.state = 'active';
  SELECT * INTO sub FROM subscriptions WHERE id = p_subscription;
  RETURN QUERY SELECT sub.id, sub.state, sub.ends_at;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_subscription(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_subscription(uuid,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.issue_content_license(
  p_session uuid, p_digest text, p_license uuid, p_course_version uuid,
  p_licensee uuid, p_valid_from timestamptz, p_valid_to timestamptz
) RETURNS TABLE(license_id uuid, status text, valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing content_licenses%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_finance_actor(p_session, p_digest, p_licensee);
  IF p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from THEN
    RAISE EXCEPTION 'license interval is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM content_licenses WHERE id = p_license;
  IF FOUND THEN
    IF existing.course_version_id IS DISTINCT FROM p_course_version
       OR existing.licensee_id IS DISTINCT FROM p_licensee THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.status, existing.valid_to;
    RETURN;
  END IF;
  INSERT INTO content_licenses(
    id, course_version_id, licensee_id, valid_from, valid_to, terms, status
  ) VALUES (
    p_license, p_course_version, p_licensee, p_valid_from, p_valid_to, '{}'::jsonb, 'active'
  );
  RETURN QUERY SELECT p_license, 'active'::text, p_valid_to;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_content_license(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_content_license(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) TO becomuna_app;

-- Completion policy
CREATE OR REPLACE FUNCTION becomuna_auth.publish_completion_policy(
  p_session uuid, p_digest text, p_owner uuid, p_policy uuid, p_code text,
  p_revision integer, p_requires_course boolean, p_requires_time boolean,
  p_minimum_minutes integer, p_rules jsonb
) RETURNS TABLE(policy_id uuid, code text, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
       OR existing.revision IS DISTINCT FROM p_revision THEN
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
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_completion_policy(uuid,text,uuid,uuid,text,integer,boolean,boolean,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_completion_policy(uuid,text,uuid,uuid,text,integer,boolean,boolean,integer,jsonb) TO becomuna_app;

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
  existing class_outcomes%ROWTYPE;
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
  UPDATE class_outcomes AS outcome
  SET is_current = false
  WHERE outcome.class_enrollment_id = p_class_enrollment
    AND outcome.kind = 'completion'
    AND outcome.is_current;
  INSERT INTO class_outcomes(
    id, class_enrollment_id, kind, result, actor_id, decided_at, is_current,
    completion_policy_version_id, class_id
  ) VALUES (
    p_outcome, p_class_enrollment, 'completion', COALESCE(p_result, '{}'::jsonb),
    actor_id, now(), true, p_policy, ce.class_id
  );
  UPDATE class_enrollments AS enrollment
  SET state = 'completed', ends_at = now()
  WHERE enrollment.id = p_class_enrollment AND enrollment.state = 'active';
  RETURN QUERY SELECT p_outcome, p_class_enrollment, 'completion'::text, p_policy;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_class_completion(uuid,text,uuid,uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_class_completion(uuid,text,uuid,uuid,uuid,jsonb) TO becomuna_app;
