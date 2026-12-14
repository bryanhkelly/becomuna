-- Unallocated candidate; existing refund operation and ledger. Full reversal follows
-- personal rights disposition. Partial refund is financial only pending policy approval.
-- Disposable verification only; do not apply to primary.
CREATE OR REPLACE FUNCTION becomuna_auth.reconcile_personal_purchase_refund(p_session uuid, p_digest text, p_order uuid, p_refund uuid, p_allocation uuid, p_request uuid)
 RETURNS TABLE(allocation_id uuid, invoice_line_id uuid, amount numeric, allocated numeric, outstanding numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; pay payments%ROWTYPE;
 rf refunds%ROWTYPE; prior payment_line_allocations%ROWTYPE;
 applied numeric; remaining_refund numeric; original_net numeric; net numeric;
 institutional boolean; v_license uuid;
BEGIN
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR num_nonnulls(po.buyer_person_id,po.buyer_organization_id)<>1 THEN
  RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 a:=becomuna_auth.require_finance_actor(p_session,p_digest,po.seller_organization_id);
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'single line required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 institutional:=po.buyer_organization_id IS NOT NULL;
 IF institutional THEN
  PERFORM becomuna_auth.require_curriculum_record_workspace(po.seller_organization_id);
  IF NOT becomuna_auth.actor_has_organization_permission(po.seller_organization_id,'write_finance') THEN
   RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF pl.curriculum_course_version_id IS NULL OR pl.curriculum_distribution_agreement_id IS NULL
     OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
     OR pl.beneficiary_person_id IS NOT NULL OR pl.requested_deployment_id IS NOT NULL OR pl.quantity<>1 THEN
   RAISE EXCEPTION 'curriculum purchase pin required' USING ERRCODE='check_violation';
  END IF;
 END IF;
 SELECT * INTO rf FROM refunds WHERE id=p_refund;
 SELECT * INTO pay FROM payments WHERE id=rf.payment_id;
 SELECT * INTO inv FROM invoices WHERE id=pay.invoice_id FOR UPDATE;
 IF inv.id IS NULL OR inv.payer_person_id IS DISTINCT FROM po.buyer_person_id
    OR inv.payer_id IS DISTINCT FROM po.buyer_organization_id
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id
    OR inv.currency IS DISTINCT FROM po.currency THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id IS NOT DISTINCT FROM po.buyer_person_id
   AND o.payer_organization_id IS NOT DISTINCT FROM po.buyer_organization_id
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount*pl.quantity
   AND l.currency=po.currency FOR UPDATE OF l;
 IF NOT FOUND OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO pay FROM payments WHERE id=rf.payment_id AND invoice_id=inv.id FOR UPDATE;
 SELECT * INTO rf FROM refunds WHERE id=p_refund AND payment_id=pay.id FOR UPDATE;
 SELECT * INTO prior FROM payment_line_allocations WHERE payment_id=pay.id AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_allocation OR prior.invoice_line_id IS DISTINCT FROM il.id
     OR prior.refund_id IS DISTINCT FROM rf.id OR prior.allocated_by IS DISTINCT FROM a THEN
   RAISE EXCEPTION 'refund allocation conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,il.id,prior.amount,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
  RETURN;
 END IF;
 IF inv.state<>'issued' OR il.invoice_state<>'issued' OR pay.state IS DISTINCT FROM 'settled'
    OR rf.state IS DISTINCT FROM 'settled' OR pay.currency IS DISTINCT FROM po.currency
    OR NOT EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.refund_id=rf.id
       AND e.provider=pay.provider AND e.provider_account=pay.provider_account AND e.state='applied'
       AND (NOT institutional OR (e.verified_at IS NOT NULL AND e.event_kind='refund.settled'))) THEN
  RAISE EXCEPTION 'verified settled refund required' USING ERRCODE='check_violation';
 END IF;
 SELECT rf.amount-COALESCE(sum(x.amount),0) INTO remaining_refund
 FROM payment_line_allocations x WHERE x.refund_id=rf.id;
 SELECT COALESCE(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0)
 INTO original_net FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il.id;
 applied:=least(remaining_refund,original_net);
 IF applied IS NULL OR applied<=0 THEN
  RAISE EXCEPTION 'no reversible allocation' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO payment_line_allocations(id,payment_id,refund_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
 VALUES(p_allocation,pay.id,rf.id,inv.id,il.id,po.currency,applied,now(),a,p_request);
 SELECT b.allocated INTO net FROM invoice_line_balance(il.id) b;
 IF net=0 AND pl.state='fulfilled' AND institutional THEN
  SELECT cl.id INTO STRICT v_license FROM purchase_fulfillments pf
  JOIN content_licenses cl ON cl.id=pf.content_license_id
  WHERE pf.line_id=pl.id AND pf.state='active'
    AND cl.course_version_id=pl.curriculum_course_version_id
    AND cl.licensee_id=po.buyer_organization_id
    AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1',
      'usage','organization_instruction','orderLineId',pl.id,
      'distributionAgreementId',pl.curriculum_distribution_agreement_id)
  FOR UPDATE OF cl,pf;
  UPDATE content_licenses SET status='revoked' WHERE id=v_license;
  UPDATE purchase_fulfillments SET state='refunded'
   WHERE line_id=pl.id AND content_license_id=v_license AND state='active';
  UPDATE purchase_order_lines SET state='refunded' WHERE id=pl.id;
 ELSIF net=0 AND pl.state='fulfilled' THEN
  UPDATE entitlements e SET state='revoked'
  FROM purchase_fulfillments f WHERE f.line_id=pl.id AND f.entitlement_id=e.id
    AND f.state='active' AND e.person_id=po.buyer_person_id
    AND e.offering_version_id=pl.offering_version_id;
  UPDATE purchase_fulfillments SET state='refunded' WHERE line_id=pl.id AND state='active' AND entitlement_id IS NOT NULL;
  UPDATE purchase_order_lines SET state='refunded' WHERE id=pl.id;
 END IF;
 RETURN QUERY SELECT p_allocation,il.id,applied,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
END $function$;
