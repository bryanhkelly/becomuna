-- Enrollment eligibility integrity candidate; allocate through WS-00.
-- Replaces the shared private eligibility helper from 0007, not the callers.
-- Preserve the historical accepted admission; deny superseded pending offers.
CREATE OR REPLACE FUNCTION becomuna_auth.assert_class_enrollment_eligible(
  p_actor uuid, p_person uuid, p_class uuid, p_credit_mode text, p_offer uuid, p_repeat uuid,
  p_class_enrollment uuid, p_purpose text
) RETURNS TABLE (prior_enrollment_id uuid, local_identifier text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  offer_person uuid;
  offer_application uuid;
  offer_application_state text;
  offer_decision_id uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  offer_expires timestamptz;
  profile_identifier text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' OR op.id IS NULL THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.enrollment_actor_may_represent(p_actor, p_person, dep.operation_id, dep.id, cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF op.status <> 'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at <= now())
     OR (dep.ends_at IS NOT NULL AND dep.ends_at <= now()) THEN
    RAISE EXCEPTION 'class or enrollment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT (ov.configuration->>'creditEligible')::boolean INTO credit_ok
  FROM offering_versions ov WHERE ov.id = dep.offering_version_id;
  IF p_credit_mode = 'credit' AND (credit_ok IS DISTINCT FROM true OR op.kind <> 'school') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT profile.local_identifier INTO profile_identifier
  FROM person_operation_profiles profile
  WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id;
  IF p_credit_mode = 'credit' AND profile_identifier IS NULL AND NOT EXISTS (
    SELECT 1 FROM person_operation_profiles profile
    WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id
  ) THEN
    RAISE EXCEPTION 'learner profile is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT * INTO win FROM registration_windows
    WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
    ORDER BY opens_at DESC LIMIT 1;
    IF win.id IS NULL THEN
      RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'enrolled' AND NOT EXISTS (
      SELECT 1 FROM enrollments enrolled
      WHERE enrolled.person_id = p_person AND enrolled.deployment_id = dep.id
        AND enrolled.state IN ('pending', 'active')
        AND enrolled.starts_at <= now() AND (enrolled.ends_at IS NULL OR enrolled.ends_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'invited' AND NOT EXISTS (
      SELECT 1 FROM admission_offers ao
      JOIN admission_decisions ad ON ad.id = ao.decision_id
      JOIN applications ap ON ap.id = ad.application_id
      WHERE ao.id = p_offer AND ap.person_id = p_person AND ap.deployment_id = dep.id
        AND ad.decision = 'admit' AND ao.state IN ('pending','accepted')
        AND (ao.state = 'accepted' OR ao.expires_at IS NULL OR ao.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_credit_mode = 'credit' AND p_offer IS NULL THEN
    RAISE EXCEPTION 'admission offer is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT amount INTO price_amount FROM prices
  WHERE offering_version_id = dep.offering_version_id
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now())
  ORDER BY amount DESC LIMIT 1;
  IF price_amount IS NOT NULL AND price_amount > 0 AND NOT EXISTS (
    SELECT 1 FROM entitlements entitlement
    WHERE entitlement.offering_version_id = dep.offering_version_id AND entitlement.state = 'active'
      AND entitlement.valid_from <= now() AND (entitlement.valid_to IS NULL OR entitlement.valid_to > now())
      AND (entitlement.person_id = p_person OR entitlement.organization_id = op.operator_id)
  ) THEN
    RAISE EXCEPTION 'entitlement required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state, ao.expires_at,
           ap.id, ap.state, ad.id
      INTO offer_person, offer_deployment, offer_decision, offer_state, offer_expires,
           offer_application, offer_application_state, offer_decision_id
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer
    FOR SHARE OF ap;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
    END IF;
    -- Pending invitations must reflect the latest application decision. Lock
    -- the application against decide_application's FOR UPDATE before checking.
    -- Accepted admission is preserved; withdrawing it requires its lifecycle.
    IF offer_state = 'pending' AND (
      offer_application_state IS DISTINCT FROM 'decided'
      OR offer_decision_id IS DISTINCT FROM (
        SELECT d.id FROM admission_decisions d
        WHERE d.application_id = offer_application
        ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
      )
    ) THEN
      RAISE EXCEPTION 'admission offer is not current' USING ERRCODE = 'check_violation';
    END IF;
    IF offer_state = 'pending' AND offer_expires IS NOT NULL AND offer_expires <= now() THEN
      RAISE EXCEPTION 'admission offer is expired' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT id INTO prior_id FROM class_enrollments
    WHERE class_id = cls.id AND person_id = p_person AND state NOT IN ('pending', 'active')
    ORDER BY created_at DESC LIMIT 1;
    IF prior_id IS NOT NULL THEN
      IF p_repeat IS NULL THEN
        RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat;
      IF authz.id IS NULL OR authz.person_id <> p_person OR authz.prior_enrollment_id <> prior_id
         OR authz.revoked_at IS NOT NULL OR (authz.expires_at IS NOT NULL AND authz.expires_at <= now())
         OR (authz.consumed_by_enrollment_id IS NOT NULL AND authz.consumed_by_enrollment_id IS DISTINCT FROM p_class_enrollment) THEN
        RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF p_repeat IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  prior_enrollment_id := prior_id;
  local_identifier := profile_identifier;
  RETURN NEXT;
END $$;
