-- WS-08 candidate, not an allocated migration.
-- Learner self-service reservation/release only. Consumption and reversal
-- require an authorized delivery/finance command and are not exposed here.
CREATE FUNCTION becomuna_auth.reserve_or_release_learner_benefit(
 p_session uuid,p_digest text,p_benefit uuid,p_enrollment uuid,p_kind text,
 p_quantity numeric,p_predecessor uuid,p_entry uuid,p_request uuid
) RETURNS TABLE(entry_id uuid,benefit_id uuid,kind text,quantity numeric,remaining numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; b learner_benefits%ROWTYPE; e enrollments%ROWTYPE;
 prior learner_benefit_entries%ROWTYPE; aw funding_awards%ROWTYPE;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM learner_benefits WHERE id=p_benefit FOR UPDATE;
 IF NOT FOUND OR b.person_id IS DISTINCT FROM a THEN
  RAISE EXCEPTION 'benefit not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_kind NOT IN ('reserve','release') OR p_quantity IS NULL OR p_quantity<=0
    OR p_quantity>=1000000000000 OR p_quantity<>round(p_quantity,6)
    OR (p_kind='reserve' AND p_predecessor IS NOT NULL)
    OR (p_kind='release' AND p_predecessor IS NULL) THEN
  RAISE EXCEPTION 'invalid benefit action' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM learner_benefit_entries WHERE benefit_id=p_benefit AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_entry OR prior.enrollment_id IS DISTINCT FROM p_enrollment
     OR prior.kind IS DISTINCT FROM p_kind OR prior.quantity IS DISTINCT FROM p_quantity
     OR prior.predecessor_id IS DISTINCT FROM p_predecessor THEN
   RAISE EXCEPTION 'benefit payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,b.id,prior.kind,prior.quantity,learner_benefit_remaining(b.id,'infinity'::timestamptz);
  RETURN;
 END IF;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment AND person_id=a FOR SHARE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_kind='reserve' THEN
  IF e.state NOT IN ('pending','active') OR (b.entitlement_id IS NULL AND b.award_id IS NULL) THEN
   RAISE EXCEPTION 'benefit not applicable' USING ERRCODE='check_violation';
  END IF;
  IF b.entitlement_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM entitlements t JOIN deployments d ON d.offering_version_id=t.offering_version_id
   WHERE t.id=b.entitlement_id AND t.person_id=a AND d.id=e.deployment_id) THEN
   RAISE EXCEPTION 'benefit offering mismatch' USING ERRCODE='check_violation';
  END IF;
  IF b.award_id IS NOT NULL THEN
   SELECT * INTO aw FROM funding_awards WHERE id=b.award_id FOR SHARE;
   IF aw.id IS NULL OR (b.unit='money' AND b.currency IS DISTINCT FROM aw.currency)
      OR NOT EXISTS(SELECT 1 FROM funding_allocations f JOIN deployments d ON d.id=f.deployment_id
       JOIN operations o ON o.id=d.operation_id WHERE f.award_id=aw.id AND d.id=e.deployment_id
       AND o.operator_id=aw.recipient_id AND f.amount>0) THEN
    RAISE EXCEPTION 'benefit award scope mismatch' USING ERRCODE='check_violation';
   END IF;
  END IF;
 END IF;
 -- Existing immutable ledger trigger enforces effective dates, balance,
 -- predecessor ownership and cumulative release quantity under the benefit lock.
 INSERT INTO learner_benefit_entries(id,benefit_id,enrollment_id,kind,quantity,request_key,occurred_at,predecessor_id)
 VALUES(p_entry,b.id,e.id,p_kind,p_quantity,p_request,now(),p_predecessor);
 RETURN QUERY SELECT p_entry,b.id,p_kind,p_quantity,learner_benefit_remaining(b.id,'infinity'::timestamptz);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_or_release_learner_benefit(uuid,text,uuid,uuid,text,numeric,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reserve_or_release_learner_benefit(uuid,text,uuid,uuid,text,numeric,uuid,uuid,uuid) TO becomuna_app;
