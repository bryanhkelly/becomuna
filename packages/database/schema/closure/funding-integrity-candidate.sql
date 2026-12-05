-- Unallocated Phase 04B candidate; use existing operational facts, no new ledger.
LOCK TABLE public.funding_applications, public.funding_awards, public.funding_allocations, public.funding_claims, public.funding_disbursements IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE public.funding_awards ADD CONSTRAINT funding_award_positive_amount CHECK(amount>0);
ALTER TABLE public.funding_disbursements ADD CONSTRAINT funding_disbursement_positive_amount CHECK(amount>0);
-- Reject preexisting overcommitments rather than rewriting historical facts.
DO $preflight$
BEGIN
 IF EXISTS(SELECT 1 FROM public.funding_claims c JOIN public.funding_allocations a ON a.id=c.allocation_id WHERE c.state IN ('submitted','approved') GROUP BY a.id,a.amount HAVING sum(c.amount)>a.amount)
 OR EXISTS(SELECT 1 FROM public.funding_awards a JOIN public.funding_applications f ON f.id=a.application_id WHERE a.state<>'revoked' GROUP BY f.id,f.amount HAVING sum(a.amount)>f.amount)
 OR EXISTS(SELECT 1 FROM public.funding_disbursements d JOIN public.funding_awards a ON a.id=d.award_id WHERE d.state<>'reversed' GROUP BY a.id,a.amount HAVING sum(d.amount)>a.amount)
 OR EXISTS(SELECT 1 FROM public.funding_disbursements d JOIN public.funding_claims c ON c.id=d.claim_id WHERE d.state<>'reversed' GROUP BY c.id,c.amount HAVING sum(d.amount)>c.amount)
 THEN RAISE EXCEPTION 'funding preflight found overcommitted source rows' USING ERRCODE='check_violation'; END IF;
END $preflight$;
CREATE FUNCTION becomuna_auth.guard_funding_claim_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $claim$
DECLARE cap numeric; used numeric;
BEGIN
 IF NEW.state NOT IN ('submitted','approved') THEN RETURN NEW; END IF;
 SELECT amount INTO STRICT cap FROM public.funding_allocations WHERE id=NEW.allocation_id FOR UPDATE;
 SELECT coalesce(sum(amount),0) INTO used FROM public.funding_claims WHERE allocation_id=NEW.allocation_id AND state IN ('submitted','approved') AND id IS DISTINCT FROM NEW.id;
 IF used+NEW.amount>cap THEN RAISE EXCEPTION 'claims exceed funding allocation' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $claim$;
CREATE FUNCTION becomuna_auth.guard_funding_award_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $award$
DECLARE cap numeric; used numeric;
BEGIN
 IF NEW.application_id IS NOT NULL AND NEW.state<>'revoked' THEN
  SELECT amount INTO STRICT cap FROM public.funding_applications WHERE id=NEW.application_id FOR UPDATE;
  SELECT coalesce(sum(amount),0) INTO used FROM public.funding_awards WHERE application_id=NEW.application_id AND state<>'revoked' AND id IS DISTINCT FROM NEW.id;
  IF used+NEW.amount>cap THEN RAISE EXCEPTION 'awards exceed funding application' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.amount IS DISTINCT FROM OLD.amount THEN
  IF NEW.amount<(SELECT coalesce(sum(amount),0) FROM public.funding_allocations WHERE award_id=NEW.id)
    OR NEW.amount<(SELECT coalesce(sum(amount),0) FROM public.funding_disbursements WHERE award_id=NEW.id AND state<>'reversed') THEN
   RAISE EXCEPTION 'award amount below committed funding' USING ERRCODE='check_violation';
  END IF;
 END IF;
 RETURN NEW;
END $award$;
CREATE FUNCTION becomuna_auth.guard_funding_disbursement_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $disb$
DECLARE cap numeric; used numeric; claim_cap numeric;
BEGIN
 IF NEW.state='reversed' THEN RETURN NEW; END IF;
 -- Same lock order as canonical reconciliation: claim first, then award.
 IF NEW.claim_id IS NOT NULL THEN
  SELECT amount INTO STRICT claim_cap FROM public.funding_claims WHERE id=NEW.claim_id FOR UPDATE;
  SELECT coalesce(sum(amount),0) INTO used FROM public.funding_disbursements WHERE claim_id=NEW.claim_id AND state<>'reversed' AND id IS DISTINCT FROM NEW.id;
  IF used+NEW.amount>claim_cap THEN RAISE EXCEPTION 'disbursements exceed funding claim' USING ERRCODE='check_violation'; END IF;
 END IF;
 SELECT amount INTO STRICT cap FROM public.funding_awards WHERE id=NEW.award_id FOR UPDATE;
 SELECT coalesce(sum(amount),0) INTO used FROM public.funding_disbursements WHERE award_id=NEW.award_id AND state<>'reversed' AND id IS DISTINCT FROM NEW.id;
 IF used+NEW.amount>cap THEN RAISE EXCEPTION 'disbursements exceed funding award' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $disb$;
CREATE FUNCTION becomuna_auth.guard_funding_allocation_floor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $floor$
BEGIN
 IF NEW.amount<(SELECT coalesce(sum(amount),0) FROM public.funding_claims WHERE allocation_id=NEW.id AND state IN ('submitted','approved')) THEN
  RAISE EXCEPTION 'allocation below committed claims' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $floor$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_funding_claim_cap(),becomuna_auth.guard_funding_award_cap(),becomuna_auth.guard_funding_disbursement_cap(),becomuna_auth.guard_funding_allocation_floor() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER funding_claims_cap BEFORE INSERT OR UPDATE OF allocation_id,amount,state ON public.funding_claims FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_claim_cap();
CREATE TRIGGER funding_awards_cap BEFORE INSERT OR UPDATE OF application_id,amount,state ON public.funding_awards FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_award_cap();
CREATE TRIGGER funding_disbursements_cap BEFORE INSERT OR UPDATE OF award_id,claim_id,amount,state ON public.funding_disbursements FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_disbursement_cap();
CREATE TRIGGER funding_allocations_claim_floor BEFORE UPDATE OF amount ON public.funding_allocations FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_allocation_floor();

CREATE OR REPLACE FUNCTION becomuna_auth.award_funding_application(p_session uuid, p_digest text, p_application uuid, p_award uuid, p_allocation uuid, p_deployment uuid, p_amount numeric, p_benefit uuid, p_learner uuid, p_quantity numeric, p_unit text)
 RETURNS TABLE(award_id uuid, allocation_id uuid, benefit_id uuid, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
  SELECT * INTO existing FROM funding_awards WHERE id = p_award;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
       OR existing.amount IS DISTINCT FROM p_amount
       OR NOT EXISTS (SELECT 1 FROM funding_allocations al WHERE al.id=p_allocation AND al.award_id=existing.id AND al.deployment_id=p_deployment AND al.amount=p_amount)
       OR NOT EXISTS (SELECT 1 FROM learner_benefits lb WHERE lb.id=p_benefit AND lb.award_id=existing.id AND lb.person_id=p_learner AND lb.unit=p_unit AND lb.authorized_quantity=p_quantity) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, p_allocation, p_benefit, existing.state;
    RETURN;
  END IF;
  IF app.id IS NULL OR app.state NOT IN ('submitted', 'approved') OR opp.state <> 'open'
     OR dep.id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount > app.amount
     OR p_quantity IS NULL OR p_quantity <= 0
     OR (p_unit='money' AND p_quantity>p_amount) THEN
    RAISE EXCEPTION 'funding award is invalid' USING ERRCODE = 'check_violation';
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
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_funding_claim(p_session uuid, p_digest text, p_allocation uuid, p_claim uuid, p_amount numeric, p_budget uuid, p_request uuid)
 RETURNS TABLE(claim_id uuid, allocation_id uuid, state text, amount numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
  SELECT * INTO existing FROM funding_claims WHERE id = p_claim;
  IF FOUND THEN
    IF existing.allocation_id IS DISTINCT FROM p_allocation
       OR existing.amount IS DISTINCT FROM p_amount
       OR existing.budget_version_id IS DISTINCT FROM p_budget THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.allocation_id, existing.state, existing.amount;
    RETURN;
  END IF;
  IF alloc.id IS NULL OR award.state <> 'active' OR p_amount IS NULL OR p_amount <= 0 OR p_amount > alloc.amount
      OR award.valid_from > now() OR (award.valid_to IS NOT NULL AND award.valid_to <= now()) THEN
    RAISE EXCEPTION 'funding claim is invalid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO funding_budget_versions(id, award_id, revision, state, approved_by)
  VALUES (p_budget, award.id, 1, 'approved', actor_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM funding_budget_versions b WHERE b.id=p_budget AND b.award_id=award.id AND b.state='approved') THEN
    RAISE EXCEPTION 'approved funding budget required' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO funding_claims(
    id, allocation_id, amount, state, submitted_at, award_id, deployment_id,
    currency, budget_version_id
  ) VALUES (
    p_claim, p_allocation, p_amount, 'submitted', now(), award.id, alloc.deployment_id,
    award.currency, p_budget
  );
  RETURN QUERY SELECT p_claim, p_allocation, 'submitted'::text, p_amount;
END $command$;
