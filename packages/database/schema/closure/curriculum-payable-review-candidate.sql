-- Partner settlement review uses the existing payable and immutable audit evidence.
-- No provider transfer or paid-state writer is implied by approval.
CREATE FUNCTION becomuna_auth.list_curriculum_supplier_payables(
 p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid
) RETURNS TABLE(payable_id uuid,order_id uuid,payment_id uuid,agreement_id uuid,
 supplier_id uuid,distributor_id uuid,course_version_id uuid,title text,
 currency text,amount numeric,state text,net_collected numeric,expected_amount numeric,
 reconciliation_required boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_organization AND o.status='active')
   OR NOT (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')) THEN
  RAISE EXCEPTION 'supplier earnings not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN RAISE EXCEPTION 'invalid page size' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY
 SELECT pp.id,po.id,pay.id,pp.agreement_id,pp.payee_id,po.seller_organization_id,cv.id,cv.title,
  pp.currency,pp.amount,pp.state,balance.net,round(balance.net*(da.terms->>'supplierShareBps')::integer/10000::numeric,c.minor_units),
  (pp.amount IS DISTINCT FROM round(balance.net*(da.terms->>'supplierShareBps')::integer/10000::numeric,c.minor_units)
    OR balance.net<0 OR balance.net>pl.unit_amount OR balance.positive_count=0
    OR pay.state<>'settled' OR NOT EXISTS(SELECT 1 FROM payment_provider_events e
      WHERE e.payment_id=pay.id AND e.provider=pay.provider AND e.provider_account=pay.provider_account
       AND e.state='applied' AND e.verified_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM refunds rf WHERE rf.payment_id=pay.id AND (rf.state='pending'
      OR (rf.state='settled' AND rf.amount IS DISTINCT FROM
       (SELECT coalesce(sum(x.amount),0) FROM payment_line_allocations x WHERE x.refund_id=rf.id))))
    OR EXISTS(SELECT 1 FROM payment_line_allocations x
      WHERE (x.invoice_line_id=il.id AND x.payment_id<>pay.id)
         OR (x.payment_id=pay.id AND x.invoice_line_id<>il.id)))
 FROM partner_payables pp JOIN payments pay ON pay.id=pp.payment_id AND pay.currency=pp.currency
 JOIN invoices inv ON inv.id=pay.invoice_id AND inv.currency=pp.currency
 JOIN invoice_lines il ON il.invoice_id=inv.id
 JOIN financial_obligations fo ON fo.id=il.obligation_id
 JOIN purchase_order_lines pl ON fo.reference='purchase-line:'||pl.id::text
 JOIN purchase_orders po ON po.id=pl.order_id AND po.seller_organization_id=inv.issuer_id
  AND po.buyer_organization_id=inv.payer_id AND po.currency=pp.currency
 JOIN distribution_agreements da ON da.id=pl.curriculum_distribution_agreement_id
 JOIN course_versions cv ON cv.id=pl.curriculum_course_version_id
 JOIN revenue_share_agreements rsa ON rsa.id=pp.agreement_id
 JOIN relationships rel ON rel.id=rsa.relationship_id
 JOIN entity_refs src ON src.id=rel.source_id AND src.kind='organization' AND src.organization_id=pp.payee_id
 JOIN entity_refs dst ON dst.id=rel.target_id AND dst.kind='organization' AND dst.organization_id=po.seller_organization_id
 JOIN currencies c ON c.code=pp.currency
 CROSS JOIN LATERAL (
  SELECT coalesce(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0) net,
    count(*) FILTER(WHERE x.refund_id IS NULL) positive_count
  FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il.id
 ) balance
 WHERE p_organization IN(pp.payee_id,po.seller_organization_id)
  AND (p_after IS NULL OR pp.id>p_after)
  AND po.state='completed' AND pl.quantity=1
  AND pl.beneficiary_organization_id=po.buyer_organization_id
  AND da.distributor_id=po.seller_organization_id AND da.curriculum_accepted_at<=po.created_at
  AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1','supplierId',pp.payee_id,
    'courseVersionId',cv.id,'revenueShareAgreementId',pp.agreement_id)
  AND rsa.curriculum_decision='accepted'
  AND rsa.terms->'supplierShareBps'=da.terms->'supplierShareBps'
  AND fo.issuer_id=po.seller_organization_id AND fo.payer_organization_id=po.buyer_organization_id
  AND il.price_id=pl.price_id AND il.amount=pl.unit_amount AND il.currency=po.currency
  AND (SELECT count(*) FROM purchase_order_lines q WHERE q.order_id=po.id)=1
  AND (SELECT count(*) FROM invoice_lines q WHERE q.invoice_id=inv.id)=1
  AND EXISTS(SELECT 1 FROM purchase_fulfillments pf JOIN content_licenses cl ON cl.id=pf.content_license_id
    WHERE pf.line_id=pl.id AND pf.state IN('active','refunded') AND cl.course_version_id=cv.id
     AND cl.licensee_id=po.buyer_organization_id
     AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1','orderLineId',pl.id,
       'distributionAgreementId',da.id,'acceptedTerms',da.terms))
 ORDER BY pp.id LIMIT p_limit;
END $fn$;

CREATE FUNCTION becomuna_auth.review_curriculum_supplier_payable(
 p_session uuid,p_digest text,p_organization uuid,p_order uuid,p_payment uuid,p_payable uuid,
 p_action text,p_expected_amount numeric,p_request uuid
) RETURNS TABLE(payable_id uuid,amount numeric,state text,review_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; scope_ref uuid; e record; pp partner_payables%ROWTYPE; prior audit_events%ROWTYPE;
 request_data jsonb; old_data jsonb;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
   OR NOT EXISTS(SELECT 1 FROM purchase_orders o WHERE o.id=p_order AND o.seller_organization_id=p_organization) THEN
  RAISE EXCEPTION 'payable review not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_request IS NULL OR p_action IS NULL OR p_action NOT IN('approve','reconcile')
   OR p_expected_amount IS NULL OR p_expected_amount<0
   OR p_expected_amount::text IN('NaN','Infinity','-Infinity') THEN
  RAISE EXCEPTION 'invalid payable review' USING ERRCODE='check_violation'; END IF;
 scope_ref:=becomuna_auth.resolve_scope_ref(p_organization,'organization',p_organization);
 request_data:=jsonb_build_object('orderId',p_order,'paymentId',p_payment,'payableId',p_payable,
   'action',p_action,'expectedAmount',p_expected_amount);
 PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-payable-review/'||p_request::text,0));
 SELECT * INTO prior FROM audit_events a WHERE a.id=p_request;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM actor_id OR prior.scope_id IS DISTINCT FROM scope_ref
    OR prior.object_type<>'partner_payable' OR prior.object_id IS DISTINCT FROM p_payable
    OR prior.action<>'curriculum_payable.'||p_action
    OR prior.details->'request' IS DISTINCT FROM request_data THEN
   RAISE EXCEPTION 'payable review payload conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN QUERY SELECT p_payable,(prior.details->'result'->>'amount')::numeric,prior.details->'result'->>'state',prior.id;
  RETURN;
 END IF;
 -- Same order -> invoice -> payment lock order as the refund and accrual commands.
 SELECT * INTO STRICT e FROM becomuna_auth.curriculum_supplier_earnings(p_session,p_digest,p_order,p_payment);
 SELECT * INTO pp FROM partner_payables q WHERE q.id=p_payable AND q.agreement_id=e.agreement_id
   AND q.payment_id=p_payment AND q.payee_id=e.supplier_id AND q.currency=e.currency FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payable review not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF (SELECT count(*) FROM partner_payables q WHERE q.agreement_id=e.agreement_id AND q.payment_id=p_payment AND q.payee_id=e.supplier_id)<>1
    OR e.earned IS DISTINCT FROM p_expected_amount THEN
  RAISE EXCEPTION 'payable amount or lineage changed; refresh review' USING ERRCODE='check_violation'; END IF;
 old_data:=jsonb_build_object('amount',pp.amount,'state',pp.state);
 IF p_action='approve' THEN
  IF pp.state<>'pending' OR pp.amount IS DISTINCT FROM e.earned OR pp.amount<=0 THEN
   RAISE EXCEPTION 'payable must be pending and reconciled before approval' USING ERRCODE='check_violation'; END IF;
  UPDATE partner_payables SET state='approved' WHERE id=pp.id RETURNING * INTO pp;
 ELSE
  -- Explicit correction of an unpaid approval after a verified refund. A paid
  -- payable needs a separate recovery/credit workflow; never erase settlement.
  IF pp.state<>'approved' OR pp.amount<=e.earned THEN
   RAISE EXCEPTION 'only an unpaid reduced approval can be reconciled' USING ERRCODE='check_violation'; END IF;
  UPDATE partner_payables SET amount=e.earned,state=CASE WHEN e.earned=0 THEN 'cancelled' ELSE 'pending' END
    WHERE id=pp.id RETURNING * INTO pp;
 END IF;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(p_request,actor_id,scope_ref,'curriculum_payable.'||p_action,'partner_payable',pp.id,clock_timestamp(),
   jsonb_build_object('request',request_data,'previous',old_data,'result',jsonb_build_object('amount',pp.amount,'state',pp.state)),p_session);
 RETURN QUERY SELECT pp.id,pp.amount,pp.state,p_request;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.list_curriculum_supplier_payables(uuid,text,uuid,integer,uuid),
 becomuna_auth.review_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid,uuid,text,numeric,uuid)
 FROM PUBLIC,becomuna_app,becomuna_api_runtime;
