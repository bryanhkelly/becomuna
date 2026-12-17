-- WS-COMMERCE: hosted payment receipts for the Becomuna merchant of record.
--
-- Becomuna is the merchant of record. One platform provider account receives
-- buyer payments; seller organizations keep their existing invoice, ledger and
-- fulfillment records. A signed provider event is recorded, applied to the
-- order's issued invoice and allocated in one transaction. Fulfillment is a
-- separate transaction so a fulfillment failure never discards received money,
-- and a recovery worker can complete it later.
--
-- These commands are executable only by the dedicated payment worker role.
-- They are not end-user operations and are never granted to becomuna_app or the
-- API runtime.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_payment_worker') THEN
    CREATE ROLE becomuna_payment_worker NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_payment_worker'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app','becomuna_payment_worker','MEMBER')
    OR pg_has_role('becomuna_payment_worker','becomuna_app','MEMBER')
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime'
      AND pg_has_role(r.oid,'becomuna_payment_worker','MEMBER')) THEN
    RAISE EXCEPTION 'unsafe payment worker role';
  END IF;
END $$;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_payment_worker;

-- Shared paid fulfillment body. The public buyer command authenticates the
-- buyer; the worker command resolves the buyer from the order. Behavior is the
-- behavior of the previous fulfill_paid_personal_purchase.
CREATE FUNCTION becomuna_auth.fulfill_paid_personal_purchase_as(
 p_buyer uuid,p_order uuid,p_entitlement uuid,p_fulfillment uuid,p_request uuid
) RETURNS TABLE(order_id uuid,line_id uuid,entitlement_id uuid,fulfillment_id uuid,offering_version_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; prior purchase_fulfillments%ROWTYPE;
 due numeric; net numeric; issued_count integer;
BEGIN
 a:=p_buyer;
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR a IS NULL OR po.buyer_person_id IS DISTINCT FROM a THEN
  RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'single line required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 IF pl.quantity<>1 OR pl.unit_amount<=0 OR pl.currency<>po.currency THEN
  RAISE EXCEPTION 'paid personal purchase required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM purchase_fulfillments WHERE request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_fulfillment OR prior.line_id IS DISTINCT FROM pl.id
     OR prior.entitlement_id IS DISTINCT FROM p_entitlement THEN
   RAISE EXCEPTION 'fulfillment payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT p_order,pl.id,p_entitlement,prior.id,pl.offering_version_id,prior.state;
  RETURN;
 END IF;
 IF po.state<>'accepted' OR pl.state<>'open'
    OR EXISTS(SELECT 1 FROM purchase_fulfillments WHERE line_id=pl.id) THEN
  RAISE EXCEPTION 'purchase not fulfillable' USING ERRCODE='check_violation';
 END IF;
 SELECT count(*) INTO issued_count
 FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
 JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id=a AND i.state='issued';
 IF issued_count<>1 THEN
  RAISE EXCEPTION 'one issued invoice required' USING ERRCODE='check_violation';
 END IF;
 SELECT i.* INTO inv FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
 JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id=a AND i.state='issued' FOR UPDATE OF i;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=a
   AND o.state='open' AND o.amount=pl.unit_amount
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount
   AND l.currency=po.currency AND l.invoice_state='issued' FOR UPDATE OF l;
 IF NOT FOUND OR inv.payer_person_id IS DISTINCT FROM a
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id OR inv.currency IS DISTINCT FROM po.currency
    OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'purchase invoice mismatch' USING ERRCODE='check_violation';
 END IF;
 -- Serialize against payment state/refund operations using the canonical payment row.
 PERFORM p.id FROM payments p WHERE p.invoice_id=inv.id ORDER BY p.id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM payment_line_allocations x JOIN payments p ON p.id=x.payment_id
           WHERE x.invoice_line_id=il.id AND (p.state<>'settled' OR NOT EXISTS(
             SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
             AND e.provider=p.provider AND e.provider_account=p.provider_account AND e.state='applied')))
    OR EXISTS(SELECT 1 FROM refunds f JOIN payments p ON p.id=f.payment_id
              WHERE p.invoice_id=inv.id AND f.state IN ('pending','settled')) THEN
  RAISE EXCEPTION 'settlement under reversal' USING ERRCODE='check_violation';
 END IF;
 SELECT b.outstanding,b.allocated INTO due,net FROM invoice_line_balance(il.id) b;
 IF due IS DISTINCT FROM 0 OR net IS DISTINCT FROM il.amount THEN
  RAISE EXCEPTION 'full settlement required' USING ERRCODE='check_violation';
 END IF;
 IF pl.beneficiary_person_id IS NULL THEN
  RAISE EXCEPTION 'beneficiary snapshot required' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO entitlements(id,offering_version_id,person_id,valid_from,state)
 VALUES(p_entitlement,pl.offering_version_id,pl.beneficiary_person_id,now(),'active');
 INSERT INTO purchase_fulfillments(id,line_id,entitlement_id,quantity,request_key,state)
 VALUES(p_fulfillment,pl.id,p_entitlement,1,p_request,'active');
 UPDATE purchase_order_lines SET state='fulfilled' WHERE id=pl.id;
 UPDATE purchase_orders SET state='completed' WHERE id=p_order;
 RETURN QUERY SELECT p_order,pl.id,p_entitlement,p_fulfillment,pl.offering_version_id,'active'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_paid_personal_purchase_as(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.fulfill_paid_personal_purchase_as(uuid,uuid,uuid,uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $acl$;

CREATE OR REPLACE FUNCTION becomuna_auth.fulfill_paid_personal_purchase(
 p_session uuid,p_digest text,p_order uuid,p_entitlement uuid,p_fulfillment uuid,p_request uuid
) RETURNS TABLE(order_id uuid,line_id uuid,entitlement_id uuid,fulfillment_id uuid,offering_version_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 RETURN QUERY SELECT * FROM becomuna_auth.fulfill_paid_personal_purchase_as(
   becomuna_auth.require_command_actor(p_session,p_digest),p_order,p_entitlement,p_fulfillment,p_request);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_paid_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.fulfill_paid_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Terms a hosted payment must match. Personal single-line orders only.
CREATE FUNCTION becomuna_auth.provider_purchase_terms(p_order uuid)
RETURNS TABLE(order_id uuid,invoice_id uuid,amount numeric,currency text,minor_units smallint,order_state text,fulfilled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT po.id,i.id,l.amount,po.currency,c.minor_units,po.state,
   EXISTS(SELECT 1 FROM purchase_fulfillments f WHERE f.line_id=pl.id)
 FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id
 JOIN financial_obligations o ON o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=po.buyer_person_id
 JOIN invoice_lines l ON l.obligation_id=o.id
 JOIN invoices i ON i.id=l.invoice_id AND i.state='issued'
 JOIN currencies c ON c.code=po.currency
 WHERE po.id=p_order AND po.buyer_person_id IS NOT NULL
   AND (SELECT count(*) FROM purchase_order_lines x WHERE x.order_id=po.id)=1
$$;

-- Record one verified provider payment event. Replay of the same event returns
-- the original result; the same event identity with a different payload is a
-- conflict. A second event for an already recorded payment adds evidence only.
-- Money is always recorded once the order has an issued invoice, even when the
-- order can no longer be fulfilled; such a payment stays unallocated for finance
-- review instead of being discarded.
CREATE FUNCTION becomuna_auth.record_provider_payment(
 p_provider text,p_account text,p_event_id text,p_payload_digest text,
 p_order uuid,p_payment_reference text,p_amount numeric,p_currency text,
 p_event uuid,p_payment uuid,p_allocation uuid
) RETURNS TABLE(payment_id uuid,allocation_id uuid,outstanding numeric,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; pay payments%ROWTYPE;
 ev payment_provider_events%ROWTYPE; alloc payment_line_allocations%ROWTYPE;
 due numeric; applied numeric;
BEGIN
 IF coalesce(p_provider,'')!~'^[a-z][a-z0-9_]{1,31}$' OR coalesce(p_account,'')='' OR length(p_account)>255
    OR coalesce(p_event_id,'')='' OR length(p_event_id)>255
    OR coalesce(p_payload_digest,'')!~'^[a-f0-9]{64}$'
    OR coalesce(p_payment_reference,'')='' OR length(p_payment_reference)>255
    OR p_amount IS NULL OR p_amount<=0 OR p_currency IS NULL THEN
  RAISE EXCEPTION 'invalid provider payment' USING ERRCODE='check_violation';
 END IF;
 -- Serialize all deliveries for one provider payment, then for one event.
 PERFORM pg_advisory_xact_lock(hashtextextended('provider-payment:'||p_provider||':'||p_account||':'||p_payment_reference,0));
 SELECT * INTO ev FROM payment_provider_events
  WHERE provider=p_provider AND provider_account=p_account AND external_event_id=p_event_id;
 IF FOUND THEN
  IF ev.payload_digest IS DISTINCT FROM p_payload_digest THEN
   RAISE EXCEPTION 'provider event conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT * INTO alloc FROM payment_line_allocations x WHERE x.payment_id=ev.payment_id AND x.refund_id IS NULL
   ORDER BY x.allocated_at LIMIT 1;
  RETURN QUERY SELECT ev.payment_id,alloc.id,
    (SELECT b.outstanding FROM invoice_line_balance(alloc.invoice_line_id) b),true;
  RETURN;
 END IF;
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_person_id IS NULL
    OR (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'provider payment order not found' USING ERRCODE='no_data_found';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 SELECT i.* INTO inv FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
  JOIN financial_obligations o ON o.id=l.obligation_id
  WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
    AND o.payer_person_id=po.buyer_person_id AND i.state='issued' FOR UPDATE OF i;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'provider payment invoice not found' USING ERRCODE='no_data_found';
 END IF;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
  WHERE l.invoice_id=inv.id AND o.reference='purchase-line:'||pl.id::text FOR UPDATE OF l;
 IF upper(p_currency) IS DISTINCT FROM po.currency OR p_amount IS DISTINCT FROM il.amount
    OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'provider payment terms mismatch' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pay FROM payments p
  WHERE p.provider=p_provider AND p.provider_account=p_account AND p.external_id=p_payment_reference FOR UPDATE;
 IF FOUND THEN
  IF pay.invoice_id IS DISTINCT FROM inv.id OR pay.amount IS DISTINCT FROM p_amount
     OR pay.currency IS DISTINCT FROM po.currency OR pay.state<>'settled' THEN
   RAISE EXCEPTION 'provider payment conflict' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,
    verified_at,event_kind,payload_digest,state)
  VALUES(p_event,p_provider,p_account,p_event_id,pay.id,now(),'payment.settled',p_payload_digest,'applied');
  SELECT * INTO alloc FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.refund_id IS NULL
   ORDER BY x.allocated_at LIMIT 1;
  RETURN QUERY SELECT pay.id,alloc.id,(SELECT b.outstanding FROM invoice_line_balance(il.id) b),true;
  RETURN;
 END IF;
 INSERT INTO payments(id,invoice_id,provider,external_id,amount,currency,state,settled_at,provider_account,request_key)
 VALUES(p_payment,inv.id,p_provider,p_payment_reference,p_amount,po.currency,'settled',now(),p_account,p_payment);
 INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,
   verified_at,event_kind,payload_digest,state)
 VALUES(p_event,p_provider,p_account,p_event_id,p_payment,now(),'payment.settled',p_payload_digest,'applied');
 SELECT b.outstanding INTO due FROM invoice_line_balance(il.id) b;
 -- Allocate only to an open, unreversed order. Otherwise keep the settled money
 -- unallocated for finance review (overpayment, cancelled order, refund in flight).
 IF po.state='accepted' AND pl.state='open' AND il.invoice_state='issued' AND due>0
    AND NOT EXISTS(SELECT 1 FROM refunds f JOIN payments p ON p.id=f.payment_id
                   WHERE p.invoice_id=inv.id AND f.state IN ('pending','settled')) THEN
  applied:=least(due,p_amount);
  -- The payer's own settled payment is applied to their own invoice; the
  -- provider event above is the authority for the allocation.
  INSERT INTO payment_line_allocations(id,payment_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
  VALUES(p_allocation,p_payment,inv.id,il.id,po.currency,applied,now(),po.buyer_person_id,p_allocation);
  RETURN QUERY SELECT p_payment,p_allocation,(SELECT b.outstanding FROM invoice_line_balance(il.id) b),false;
  RETURN;
 END IF;
 RETURN QUERY SELECT p_payment,NULL::uuid,due,false;
END $$;

-- Fulfill a settled personal purchase for its own buyer. Returns the existing
-- fulfillment when the order was already fulfilled by any path.
CREATE FUNCTION becomuna_auth.fulfill_settled_personal_purchase(
 p_order uuid,p_entitlement uuid,p_fulfillment uuid,p_request uuid
) RETURNS TABLE(order_id uuid,line_id uuid,entitlement_id uuid,fulfillment_id uuid,offering_version_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE; f purchase_fulfillments%ROWTYPE;
BEGIN
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_person_id IS NULL THEN
  RAISE EXCEPTION 'purchase not found' USING ERRCODE='no_data_found';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order ORDER BY id LIMIT 1;
 SELECT * INTO f FROM purchase_fulfillments WHERE line_id=pl.id ORDER BY created_at LIMIT 1;
 IF FOUND THEN
  RETURN QUERY SELECT p_order,pl.id,f.entitlement_id,f.id,pl.offering_version_id,f.state;
  RETURN;
 END IF;
 RETURN QUERY SELECT * FROM becomuna_auth.fulfill_paid_personal_purchase_as(
   po.buyer_person_id,p_order,p_entitlement,p_fulfillment,p_request);
END $$;

-- Settled personal orders whose fulfillment has not completed (scenario 16).
CREATE FUNCTION becomuna_auth.list_unfulfilled_settled_purchases(p_limit integer)
RETURNS TABLE(order_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT po.id FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id AND pl.state='open'
 JOIN payment_line_allocations x ON x.refund_id IS NULL
 JOIN invoice_lines l ON l.id=x.invoice_line_id
 JOIN financial_obligations o ON o.id=l.obligation_id AND o.reference='purchase-line:'||pl.id::text
 WHERE po.state='accepted' AND po.buyer_person_id IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM purchase_fulfillments f WHERE f.line_id=pl.id)
   AND (SELECT b.outstanding FROM invoice_line_balance(l.id) b)=0
 GROUP BY po.id,po.created_at
 ORDER BY po.created_at,po.id
 LIMIT greatest(1,least(coalesce(p_limit,20),100))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.provider_purchase_terms(uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_provider_payment(text,text,text,text,uuid,text,numeric,text,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_settled_personal_purchase(uuid,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_unfulfilled_settled_purchases(integer) FROM PUBLIC,becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.provider_purchase_terms(uuid),
      becomuna_auth.record_provider_payment(text,text,text,text,uuid,text,numeric,text,uuid,uuid,uuid),
      becomuna_auth.fulfill_settled_personal_purchase(uuid,uuid,uuid,uuid),
      becomuna_auth.list_unfulfilled_settled_purchases(integer) FROM becomuna_api_runtime;
  END IF;
END $acl$;
GRANT EXECUTE ON FUNCTION becomuna_auth.provider_purchase_terms(uuid) TO becomuna_payment_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_provider_payment(text,text,text,text,uuid,text,numeric,text,uuid,uuid,uuid) TO becomuna_payment_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.fulfill_settled_personal_purchase(uuid,uuid,uuid,uuid) TO becomuna_payment_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_unfulfilled_settled_purchases(integer) TO becomuna_payment_worker;

-- Current purchasable prices for a deployment the actor can see. Mirrors the
-- availability rules of submit_personal_purchase; a listed price is not a
-- promise that purchase, eligibility or enrollment will succeed.
CREATE FUNCTION becomuna_auth.deployment_purchase_prices(p_deployment uuid)
RETURNS TABLE(price_id uuid,amount numeric,currency text,valid_to timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT pr.id,pr.amount,pr.currency,pr.valid_to
 FROM deployments d
 JOIN offering_versions ov ON ov.id=d.offering_version_id
 JOIN offerings o ON o.id=ov.offering_id
 JOIN programs pg ON pg.id=o.program_id
 JOIN prices pr ON pr.offering_version_id=ov.id
 WHERE d.id=p_deployment AND becomuna_auth.can_see_deployment(d.id)
   AND d.state='active' AND ov.state='published' AND o.status='available' AND pg.status='active'
   AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())
 ORDER BY pr.amount,pr.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_purchase_prices(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_purchase_prices(uuid) TO becomuna_app;
