-- Matching a service request recorded any named person as a verified provider.
-- It now requires a current qualification that someone else verified for the
-- organization, and a delivery is paid once, at the agreed rate.
CREATE OR REPLACE FUNCTION becomuna_auth.service_provider_verified(p_organization uuid, p_provider uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM professional_qualifications q
    WHERE q.person_id = p_provider AND q.organization_id = p_organization
      AND q.state = 'verified' AND q.revoked_at IS NULL
      AND q.verified_by IS NOT NULL AND q.verified_by <> q.person_id
      AND q.valid_from <= now() AND (q.valid_to IS NULL OR q.valid_to > now())
  ) AND EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_provider AND ra.revoked_at IS NULL
      AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.service_provider_verified(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.match_professional_engagement(
  p_session uuid, p_digest text, p_request uuid, p_engagement uuid, p_offering uuid,
  p_provider uuid, p_owner uuid, p_terms uuid, p_rate numeric, p_currency text
) RETURNS TABLE(engagement_id uuid, request_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  req professional_service_requests%ROWTYPE;
  existing professional_service_engagements%ROWTYPE;
BEGIN
  SELECT * INTO req FROM professional_service_requests WHERE id = p_request FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, req.operation_id, req.deployment_id, NULL, 'write_enrollment'
  );
  SELECT * INTO existing FROM professional_service_engagements WHERE id = p_engagement;
  IF FOUND THEN
    IF existing.request_id IS DISTINCT FROM p_request
       OR existing.provider_person_id IS DISTINCT FROM p_provider
       OR NOT EXISTS (
         SELECT 1 FROM professional_service_offerings o
         JOIN professional_compensation_terms t ON t.service_id = o.id
         WHERE o.id = existing.service_id AND o.owner_id = p_owner
           AND t.rate = p_rate AND t.currency = p_currency
       ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.request_id, existing.state;
    RETURN;
  END IF;
  IF req.state <> 'open' THEN
    RAISE EXCEPTION 'professional request unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_provider IS NULL OR p_provider = req.learner_id
     OR NOT EXISTS (SELECT 1 FROM operations o WHERE o.id = req.operation_id AND o.operator_id = p_owner)
     OR NOT becomuna_auth.service_provider_verified(p_owner, p_provider) THEN
    RAISE EXCEPTION 'verified provider required' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO professional_service_offerings(id, provider_id, owner_id, capability_id, title, state)
  VALUES (p_offering, p_provider, p_owner, req.capability_id, 'Professional service', 'available');
  INSERT INTO professional_compensation_terms(id, service_id, payer_id, rate, currency, basis, valid_from)
  VALUES (p_terms, p_offering, p_owner, p_rate, p_currency, 'session', now());
  INSERT INTO professional_service_engagements(
    id, service_id, operation_id, provider_person_id, learner_id, requested_by, state, request_id
  ) VALUES (
    p_engagement, p_offering, req.operation_id, p_provider, req.learner_id, actor_id, 'accepted', p_request
  );
  UPDATE professional_service_requests SET state = 'matched' WHERE id = p_request;
  RETURN QUERY SELECT p_engagement, p_request, 'accepted'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.complete_professional_engagement(
  p_session uuid, p_digest text, p_engagement uuid, p_earning uuid,
  p_quantity numeric, p_amount numeric, p_evidence uuid
) RETURNS TABLE(engagement_id uuid, earning_id uuid, state text, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  eng professional_service_engagements%ROWTYPE;
  terms professional_compensation_terms%ROWTYPE;
  existing professional_service_earnings%ROWTYPE;
BEGIN
  SELECT * INTO eng FROM professional_service_engagements WHERE id = p_engagement FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, eng.operation_id, NULL, NULL, 'write_enrollment'
  );
  SELECT * INTO existing FROM professional_service_earnings WHERE id = p_earning;
  IF FOUND THEN
    IF existing.engagement_id IS DISTINCT FROM p_engagement
       OR existing.quantity IS DISTINCT FROM p_quantity
       OR existing.amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT eng.id, existing.id, eng.state, existing.amount;
    RETURN;
  END IF;
  -- One delivery earns once, and nobody approves their own pay.
  IF eng.state NOT IN ('accepted', 'scheduled') OR eng.provider_person_id = actor_id
     OR EXISTS (SELECT 1 FROM professional_service_earnings x WHERE x.engagement_id = p_engagement) THEN
    RAISE EXCEPTION 'professional engagement unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO terms FROM professional_compensation_terms t
  WHERE t.service_id = eng.service_id AND t.valid_from <= now() AND (t.valid_to IS NULL OR t.valid_to > now())
  ORDER BY t.valid_from DESC LIMIT 1;
  IF terms.id IS NULL OR p_quantity IS NULL OR p_quantity <= 0
     OR p_amount IS DISTINCT FROM p_quantity * terms.rate THEN
    RAISE EXCEPTION 'amount must follow the agreed rate' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE professional_service_engagements
  SET state = 'delivered', evidence_id = COALESCE(p_evidence, evidence_id)
  WHERE id = p_engagement;
  UPDATE professional_service_requests SET state = 'fulfilled' WHERE id = eng.request_id;
  INSERT INTO professional_service_earnings(id, engagement_id, terms_id, quantity, amount, approved_by)
  VALUES (p_earning, p_engagement, terms.id, p_quantity, p_amount, actor_id);
  RETURN QUERY SELECT p_engagement, p_earning, 'delivered'::text, p_amount;
END $$;
