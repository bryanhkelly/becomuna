-- Unallocated #134 / AR-13 candidate. Apply only on approved disposable DB
-- after the preconditions, fulfillment and marketplace-order candidates.
-- Extend the two EXISTING purchase commands in place; no second finance API,
-- no new ledger, no extra grants. Existing personal behavior and signatures remain.
-- The existing functions have app EXECUTE; applying this file therefore activates
-- the expanded authorization path. DO NOT apply to primary or register a migration
-- before restricted role/API and exact-head integration acceptance.
-- Legacy operation names are retained for SDK compatibility until coordinated rename.
-- Proposed policy: only organization-scoped seller finance issues B2B invoices and
-- allocates settled payment. Buyer finance cannot act as seller.
-- Refund disposition, asset rights, settlement and deployment are not covered here.

CREATE OR REPLACE FUNCTION becomuna_auth.invoice_personal_purchase(
  p_session uuid, p_digest text, p_order uuid, p_invoice uuid,
  p_invoice_line uuid, p_obligation uuid
) RETURNS TABLE(order_id uuid, invoice_id uuid, invoice_line_id uuid,
                obligation_id uuid, currency text, total numeric, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid;
  v_order purchase_orders%ROWTYPE;
  v_line purchase_order_lines%ROWTYPE;
  v_obligation financial_obligations%ROWTYPE;
  v_invoice invoices%ROWTYPE;
  v_invoice_line invoice_lines%ROWTYPE;
  v_reference text;
  v_payer text;
  v_amount numeric;
  v_curriculum boolean;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO v_order FROM purchase_orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  v_curriculum := v_order.buyer_organization_id IS NOT NULL;
  IF v_curriculum THEN
    PERFORM becomuna_auth.require_curriculum_record_workspace(v_order.seller_organization_id);
    PERFORM becomuna_auth.require_finance_actor(p_session,p_digest,v_order.seller_organization_id);
    IF NOT becomuna_auth.actor_has_organization_permission(v_order.seller_organization_id,'write_finance') THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
  ELSIF v_order.buyer_person_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order) <> 1 THEN
    RAISE EXCEPTION 'single-line purchase required' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_line FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
  IF v_line.quantity <> 1 OR v_line.unit_amount <= 0 OR v_line.currency <> v_order.currency THEN
    RAISE EXCEPTION 'paid personal purchase required' USING ERRCODE='check_violation';
  END IF;
  IF v_curriculum AND (v_line.curriculum_course_version_id IS NULL
      OR v_line.beneficiary_organization_id IS DISTINCT FROM v_order.buyer_organization_id
      OR v_line.beneficiary_person_id IS NOT NULL OR v_line.requested_deployment_id IS NOT NULL) THEN
    RAISE EXCEPTION 'curriculum purchase pin required' USING ERRCODE='check_violation';
  END IF;
  v_reference := 'purchase-line:' || v_line.id::text;
  v_payer := CASE WHEN v_curriculum THEN 'org:' || v_order.buyer_organization_id::text
                  ELSE 'person:' || v_actor::text END;
  v_amount := v_line.unit_amount * v_line.quantity;
  SELECT * INTO v_obligation FROM financial_obligations
    WHERE issuer_id=v_order.seller_organization_id AND reference=v_reference FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO v_invoice_line FROM invoice_lines WHERE id=p_invoice_line;
    SELECT * INTO v_invoice FROM invoices WHERE id=p_invoice;
    IF v_obligation.id IS DISTINCT FROM p_obligation
       OR v_obligation.payer_person_id IS DISTINCT FROM v_order.buyer_person_id
       OR v_obligation.payer_organization_id IS DISTINCT FROM v_order.buyer_organization_id
       OR v_obligation.amount IS DISTINCT FROM v_amount
       OR v_obligation.currency IS DISTINCT FROM v_order.currency
       OR v_invoice_line.obligation_id IS DISTINCT FROM p_obligation
       OR v_invoice_line.invoice_id IS DISTINCT FROM p_invoice
       OR v_invoice_line.price_id IS DISTINCT FROM v_line.price_id
       OR v_invoice_line.amount IS DISTINCT FROM v_amount
       OR v_invoice.payer_person_id IS DISTINCT FROM v_order.buyer_person_id
       OR v_invoice.payer_id IS DISTINCT FROM v_order.buyer_organization_id
       OR v_invoice.currency IS DISTINCT FROM v_order.currency
       OR v_invoice_line.currency IS DISTINCT FROM v_order.currency
       OR v_invoice.issuer_id IS DISTINCT FROM v_order.seller_organization_id THEN
      RAISE EXCEPTION 'invoice payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_order,p_invoice,p_invoice_line,p_obligation,
      v_order.currency,v_amount,v_invoice.state;
    RETURN;
  END IF;
  IF v_order.state <> 'submitted' OR v_line.state <> 'open' THEN
    RAISE EXCEPTION 'purchase cannot be invoiced' USING ERRCODE='check_violation';
  END IF;
  -- New institutional invoices require a still-effective accepted mandate.
  -- Existing receipts are returned above even if the listing later withdraws.
  IF v_curriculum THEN
    PERFORM cv.id FROM course_versions cv WHERE cv.id=v_line.curriculum_course_version_id FOR SHARE;
    PERFORM ov.id FROM offering_versions ov WHERE ov.id=v_line.offering_version_id FOR SHARE;
    PERFORM da.id FROM distribution_agreements da
      WHERE da.id=v_line.curriculum_distribution_agreement_id FOR SHARE;
    IF NOT EXISTS (
      SELECT 1 FROM distribution_agreements da
      CROSS JOIN LATERAL becomuna_auth.curriculum_distribution_mandate(da.id,v_line.offering_version_id,
        v_line.curriculum_course_version_id,v_order.seller_organization_id) m
      WHERE da.id=v_line.curriculum_distribution_agreement_id
        AND da.curriculum_proposed_by IS NOT NULL AND da.curriculum_accepted_by IS NOT NULL
        AND da.curriculum_accepted_at<=v_order.created_at AND da.valid_from<=v_order.created_at
        AND da.terms @> jsonb_build_object('priceId',v_line.price_id,
          'unitAmount',v_line.unit_amount,'currency',v_line.currency)
        AND (da.terms->>'licenseValidTo' IS NULL
          OR (da.terms->>'licenseValidTo')::timestamptz>now())
    ) THEN
      RAISE EXCEPTION 'accepted supplier mandate required' USING ERRCODE='check_violation';
    END IF;
  END IF;
  INSERT INTO financial_obligations(id,issuer_id,payer_person_id,payer_organization_id,payer_key,
    reference,description,amount,currency,state)
  VALUES(p_obligation,v_order.seller_organization_id,v_order.buyer_person_id,v_order.buyer_organization_id,v_payer,
    v_reference,CASE WHEN v_curriculum THEN 'Curriculum purchase' ELSE 'Offering purchase' END,v_amount,v_order.currency,'open');
  INSERT INTO invoices(id,issuer_id,payer_person_id,payer_id,payer_key,currency,state,issued_at)
  VALUES(p_invoice,v_order.seller_organization_id,v_order.buyer_person_id,v_order.buyer_organization_id,
    v_payer,v_order.currency,'issued',now());
  INSERT INTO invoice_lines(id,invoice_id,issuer_id,payer_key,invoice_state,
    price_id,description,amount,obligation_id,currency)
  VALUES(p_invoice_line,p_invoice,v_order.seller_organization_id,v_payer,'issued',
    v_line.price_id,CASE WHEN v_curriculum THEN 'Curriculum purchase' ELSE 'Offering purchase' END,v_amount,p_obligation,v_order.currency);
  UPDATE purchase_orders SET state='accepted' WHERE id=p_order;
  RETURN QUERY SELECT p_order,p_invoice,p_invoice_line,p_obligation,
    v_order.currency,v_amount,'issued'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.allocate_personal_purchase_payment(
 p_session uuid,p_digest text,p_order uuid,p_payment uuid,p_allocation uuid,p_request uuid
) RETURNS TABLE(allocation_id uuid,invoice_line_id uuid,amount numeric,allocated numeric,outstanding numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 il invoice_lines%ROWTYPE; inv invoices%ROWTYPE; pay payments%ROWTYPE;
 prior payment_line_allocations%ROWTYPE; due numeric; available numeric; applied numeric;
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
 IF po.buyer_organization_id IS NOT NULL THEN
  PERFORM becomuna_auth.require_curriculum_record_workspace(po.seller_organization_id);
  IF NOT becomuna_auth.actor_has_organization_permission(po.seller_organization_id,'write_finance') THEN
   RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF pl.curriculum_course_version_id IS NULL OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
     OR pl.beneficiary_person_id IS NOT NULL OR pl.requested_deployment_id IS NOT NULL OR pl.quantity<>1 THEN
   RAISE EXCEPTION 'curriculum purchase pin required' USING ERRCODE='check_violation';
  END IF;
 END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO inv FROM invoices WHERE id=pay.invoice_id FOR UPDATE;
 IF inv.payer_person_id IS DISTINCT FROM po.buyer_person_id
    OR inv.payer_id IS DISTINCT FROM po.buyer_organization_id
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id
    OR inv.currency IS DISTINCT FROM po.currency THEN
  RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id IS NOT DISTINCT FROM po.buyer_person_id
   AND o.payer_organization_id IS NOT DISTINCT FROM po.buyer_organization_id
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount*pl.quantity
   AND l.currency=po.currency FOR UPDATE OF l;
 IF NOT FOUND OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment AND invoice_id=inv.id FOR UPDATE;
 SELECT * INTO prior FROM payment_line_allocations WHERE payment_id=p_payment AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_allocation OR prior.invoice_line_id IS DISTINCT FROM il.id
    OR prior.refund_id IS NOT NULL OR prior.allocated_by IS DISTINCT FROM a THEN
   RAISE EXCEPTION 'allocation payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,il.id,prior.amount,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
  RETURN;
 END IF;
 IF po.state<>'accepted' OR pl.state<>'open' OR inv.state<>'issued' OR il.invoice_state<>'issued'
    OR pay.state IS DISTINCT FROM 'settled' OR pay.currency IS DISTINCT FROM po.currency
    OR NOT EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=pay.id
       AND e.provider=pay.provider AND e.provider_account=pay.provider_account AND e.state='applied'
       AND (po.buyer_organization_id IS NULL OR (e.verified_at IS NOT NULL AND e.event_kind='payment.settled'))) THEN
  RAISE EXCEPTION 'payment not allocatable' USING ERRCODE='check_violation';
 END IF;
 SELECT b.outstanding INTO due FROM invoice_line_balance(il.id) b;
 SELECT pay.amount-COALESCE(sum(x.amount) FILTER(WHERE x.refund_id IS NULL),0)
 INTO available FROM payment_line_allocations x WHERE x.payment_id=pay.id;
 -- Do not reallocate money subject to a pending or settled refund.
 IF EXISTS(SELECT 1 FROM refunds f WHERE f.payment_id=pay.id AND f.state IN ('pending','settled')) THEN
  RAISE EXCEPTION 'payment subject to refund' USING ERRCODE='check_violation';
 END IF;
 applied:=least(due,available);
 IF applied IS NULL OR applied<=0 THEN
  RAISE EXCEPTION 'no allocatable balance' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO payment_line_allocations(id,payment_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
 VALUES(p_allocation,p_payment,inv.id,il.id,po.currency,applied,now(),a,p_request);
 RETURN QUERY SELECT p_allocation,il.id,applied,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
END $$;
