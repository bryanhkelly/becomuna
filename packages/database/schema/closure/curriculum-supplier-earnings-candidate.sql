-- Unallocated candidate. Reuses partner_payables; never issues a payout.
-- Compensation is explicitly snapshotted at supplier proposal and operator acceptance.
-- A payment is attributed to one exact curriculum line and payable. Split-payment
-- rounding and multi-line orders require separate approved policy; fail closed here.
CREATE FUNCTION becomuna_auth.curriculum_supplier_earnings(p_session uuid,p_digest text,p_order uuid,p_payment uuid)
RETURNS TABLE(order_line_id uuid,supplier_id uuid,agreement_id uuid,currency text,net_collected numeric,earned numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 da distribution_agreements%ROWTYPE; cl content_licenses%ROWTYPE; pay payments%ROWTYPE;
 supplier uuid; share_agreement uuid; bps integer; net numeric; digits integer; il_id uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_organization_id IS NULL THEN
   RAISE EXCEPTION 'earnings not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_curriculum_record_workspace(po.seller_organization_id);
 PERFORM becomuna_auth.require_finance_actor(p_session,p_digest,po.seller_organization_id);
 IF NOT becomuna_auth.actor_has_organization_permission(po.seller_organization_id,'write_finance') THEN
   RAISE EXCEPTION 'earnings not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=po.id)<>1 OR po.state<>'completed' THEN
   RAISE EXCEPTION 'completed single-line purchase required' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=po.id FOR UPDATE;
 SELECT * INTO da FROM distribution_agreements WHERE id=pl.curriculum_distribution_agreement_id;
 SELECT lic.* INTO STRICT cl FROM purchase_fulfillments pf JOIN content_licenses lic ON lic.id=pf.content_license_id
 WHERE pf.line_id=pl.id AND pf.state IN ('active','refunded')
  AND lic.course_version_id=pl.curriculum_course_version_id AND lic.licensee_id=po.buyer_organization_id
  AND lic.terms @> jsonb_build_object('kind','curriculum_distribution_v1','orderLineId',pl.id,'distributionAgreementId',da.id,'acceptedTerms',da.terms);
 supplier:=(da.terms->>'supplierId')::uuid; share_agreement:=(da.terms->>'revenueShareAgreementId')::uuid;
 bps:=(da.terms->>'supplierShareBps')::integer;
 IF da.curriculum_accepted_at IS NULL OR da.curriculum_accepted_at>po.created_at OR da.distributor_id<>po.seller_organization_id
   OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
   OR share_agreement IS NULL OR bps IS NULL OR bps NOT BETWEEN 0 AND 10000
   OR supplier IS NULL OR NOT EXISTS(SELECT 1 FROM revenue_share_agreements r JOIN relationships rel ON rel.id=r.relationship_id
     JOIN entity_refs src ON src.id=rel.source_id JOIN entity_refs dst ON dst.id=rel.target_id
     WHERE r.id=share_agreement AND src.organization_id=supplier AND dst.organization_id=po.seller_organization_id
       AND r.curriculum_decision='accepted'
       AND r.terms->'supplierShareBps'=da.terms->'supplierShareBps') THEN
   RAISE EXCEPTION 'accepted supplier compensation required' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment;
 SELECT il.id INTO il_id FROM invoices inv JOIN invoice_lines il ON il.invoice_id=inv.id
 JOIN financial_obligations fo ON fo.id=il.obligation_id
 WHERE inv.id=pay.invoice_id AND inv.issuer_id=po.seller_organization_id AND inv.payer_id=po.buyer_organization_id
   AND inv.currency=po.currency AND il.price_id=pl.price_id AND il.currency=po.currency
   AND il.amount=pl.unit_amount AND fo.reference='purchase-line:'||pl.id::text
   AND fo.payer_organization_id=po.buyer_organization_id AND fo.issuer_id=po.seller_organization_id
 FOR UPDATE OF inv,il,fo;
 IF il_id IS NULL THEN RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment FOR UPDATE;
 IF pay.state<>'settled' OR pay.currency<>po.currency OR NOT EXISTS(
  SELECT 1 FROM payment_provider_events e WHERE e.payment_id=pay.id AND e.provider=pay.provider AND e.provider_account=pay.provider_account
   AND e.state='applied' AND e.verified_at IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il_id AND x.refund_id IS NULL)
 OR EXISTS(SELECT 1 FROM payment_line_allocations x WHERE (x.invoice_line_id=il_id AND x.payment_id<>pay.id) OR (x.payment_id=pay.id AND x.invoice_line_id<>il_id)) THEN
   RAISE EXCEPTION 'verified single-payment allocation required' USING ERRCODE='check_violation'; END IF;
 -- Refuse accrual while a provider refund is unresolved or not fully reconciled.
 IF EXISTS(SELECT 1 FROM refunds rf WHERE rf.payment_id=pay.id AND (rf.state='pending' OR
    (rf.state='settled' AND rf.amount IS DISTINCT FROM (SELECT COALESCE(sum(x.amount),0) FROM payment_line_allocations x WHERE x.refund_id=rf.id)))) THEN
   RAISE EXCEPTION 'refund reconciliation required' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0) INTO net
 FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il_id;
 SELECT minor_units INTO digits FROM currencies c WHERE c.code=po.currency;
 IF net<0 OR net>pl.unit_amount OR digits IS NULL THEN RAISE EXCEPTION 'invalid earnings basis' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY SELECT pl.id,supplier,share_agreement,po.currency,net,round(net*bps/10000::numeric,digits);
END $$;

CREATE FUNCTION becomuna_auth.accrue_curriculum_supplier_payable(p_session uuid,p_digest text,p_order uuid,p_payment uuid,p_payable uuid)
RETURNS TABLE(payable_id uuid,amount numeric,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE e record; pp partner_payables%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM becomuna_auth.curriculum_supplier_earnings(p_session,p_digest,p_order,p_payment);
 -- Parent payment is already locked by earnings; serialize all candidate writers.
 IF (SELECT count(*) FROM partner_payables WHERE agreement_id=e.agreement_id AND payment_id=p_payment AND payee_id=e.supplier_id)>1 THEN
   RAISE EXCEPTION 'ambiguous supplier payables require reconciliation' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO pp FROM partner_payables WHERE agreement_id=e.agreement_id AND payment_id=p_payment AND payee_id=e.supplier_id FOR UPDATE;
 IF FOUND THEN
  IF pp.id IS DISTINCT FROM p_payable OR pp.currency IS DISTINCT FROM e.currency THEN
   RAISE EXCEPTION 'payable payload conflict' USING ERRCODE='unique_violation'; END IF;
  IF pp.amount=e.earned AND pp.state IN ('pending','approved','paid','cancelled') THEN
   RETURN QUERY SELECT pp.id,pp.amount,pp.state; RETURN;
  END IF;
  IF pp.state<>'pending' THEN
   RAISE EXCEPTION 'approved or paid earnings require correction workflow' USING ERRCODE='check_violation'; END IF;
  UPDATE partner_payables SET amount=e.earned,state=CASE WHEN e.earned=0 THEN 'cancelled' ELSE 'pending' END WHERE id=pp.id RETURNING * INTO pp;
 ELSE
  IF e.earned=0 THEN RETURN; END IF;
  INSERT INTO partner_payables(id,agreement_id,payment_id,payee_id,amount,currency,state)
   VALUES(p_payable,e.agreement_id,p_payment,e.supplier_id,e.earned,e.currency,'pending') RETURNING * INTO pp;
 END IF;
 RETURN QUERY SELECT pp.id,pp.amount,pp.state;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_supplier_earnings(uuid,text,uuid,uuid),
 becomuna_auth.accrue_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;
