-- 0290-curriculum-purchase-refunds
-- Seller finance refunds curriculum another organization bought. The payment
-- provider, the verified refund event and the reconciliation that ends the
-- license already handle an organization as payer; only the request and the
-- read of its refunds were limited to purchases by a person.

-- What finance may still return of one payment: neither refunded, on its way
-- back, nor lost to a dispute.
CREATE FUNCTION becomuna_auth.curriculum_payment_refundable(p_payment uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT greatest(p.amount
   -COALESCE((SELECT sum(r.amount) FROM refunds r
     WHERE r.payment_id=p.id AND r.state IN ('pending','settled')),0)
   -COALESCE((SELECT sum(d.amount) FROM payment_disputes d
     WHERE d.payment_id=p.id AND d.state='lost'),0),0)
 FROM payments p WHERE p.id=p_payment
$$;

-- Records a pending refund for the API to send to the provider. It settles
-- only from a verified provider event.
CREATE FUNCTION becomuna_auth.request_curriculum_refund(
 p_session uuid,p_digest text,p_organization uuid,p_order uuid,p_refund uuid,p_amount numeric
) RETURNS TABLE(refund_id uuid,payment_reference text,amount numeric,currency text,
 minor_units smallint,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE; pay payments%ROWTYPE;
 rf refunds%ROWTYPE; minor smallint; refundable numeric; wanted numeric;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance') THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_order IS NULL OR p_refund IS NULL OR (p_amount IS NOT NULL AND p_amount<=0) THEN
  RAISE EXCEPTION 'invalid refund request' USING ERRCODE='check_violation';
 END IF;
 -- Issuing the license, reconciling a refund and this request all lock the
 -- order first, so they cannot pass each other.
 SELECT * INTO po FROM purchase_orders x WHERE x.id=p_order FOR UPDATE;
 IF NOT FOUND OR po.seller_organization_id IS DISTINCT FROM p_organization
    OR po.buyer_organization_id IS NULL OR po.buyer_person_id IS NOT NULL THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF (SELECT count(*) FROM purchase_order_lines x WHERE x.order_id=po.id)<>1 THEN
  RAISE EXCEPTION 'single line required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines x WHERE x.order_id=po.id;
 IF pl.curriculum_course_version_id IS NULL OR pl.curriculum_distribution_agreement_id IS NULL
    OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
    OR pl.beneficiary_person_id IS NOT NULL OR pl.requested_deployment_id IS NOT NULL
    OR pl.quantity<>1 THEN
  RAISE EXCEPTION 'curriculum purchase pin required' USING ERRCODE='check_violation';
 END IF;
 SELECT p.* INTO pay FROM payments p
  JOIN invoice_lines l ON l.invoice_id=p.invoice_id
  JOIN financial_obligations o ON o.id=l.obligation_id
  WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
    AND o.payer_organization_id=po.buyer_organization_id AND p.state='settled'
    AND EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
      AND e.state='applied' AND e.event_kind='payment.settled')
  ORDER BY p.settled_at,p.id LIMIT 1 FOR UPDATE OF p;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'no online payment to refund' USING ERRCODE='check_violation';
 END IF;
 SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=pay.currency;
 SELECT * INTO rf FROM refunds r WHERE r.id=p_refund FOR UPDATE;
 IF FOUND THEN
  IF rf.payment_id IS DISTINCT FROM pay.id OR (p_amount IS NOT NULL AND rf.amount<>p_amount) THEN
   RAISE EXCEPTION 'refund request conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT rf.id,pay.external_id,rf.amount,pay.currency,minor,rf.state;
  RETURN;
 END IF;
 -- The provider returns the money of an inquiry, not of an open dispute.
 IF EXISTS(SELECT 1 FROM payment_disputes d WHERE d.payment_id=pay.id
    AND d.state IN ('needs_response','under_review')) THEN
  RAISE EXCEPTION 'payment is disputed' USING ERRCODE='check_violation';
 END IF;
 refundable:=becomuna_auth.curriculum_payment_refundable(pay.id);
 wanted:=COALESCE(p_amount,refundable);
 IF wanted<=0 OR wanted>refundable OR wanted<>round(wanted,minor) THEN
  RAISE EXCEPTION 'refund exceeds refundable amount' USING ERRCODE='check_violation';
 END IF;
 -- A license is issued only against an invoice paid in full, so a part refund
 -- before it would leave an order nobody can finish.
 IF pl.state='open' AND wanted<>refundable THEN
  RAISE EXCEPTION 'license not issued for a part refund' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
 VALUES(p_refund,pay.id,'becomuna:'||p_refund::text,wanted,'pending',now());
 RETURN QUERY SELECT p_refund,pay.external_id,wanted,pay.currency,minor,'pending'::text;
END $$;

-- The online payments of an organization's curriculum orders with their
-- refunds, for the finance staff of the seller and of the buyer.
CREATE FUNCTION becomuna_auth.read_curriculum_purchase_payments(
 p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid
) RETURNS TABLE(payment_id uuid,order_id uuid,buyer_organization_id uuid,
 seller_organization_id uuid,paid numeric,currency text,settled_at timestamptz,
 refundable numeric,refunds jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')) THEN
  RAISE EXCEPTION 'curriculum payments not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN
  RAISE EXCEPTION 'invalid curriculum payment page' USING ERRCODE='check_violation';
 END IF;
 RETURN QUERY
 SELECT p.id,po.id,po.buyer_organization_id,po.seller_organization_id,p.amount,p.currency,
  p.settled_at,becomuna_auth.curriculum_payment_refundable(p.id),
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
     'refundId',r.id,'amount',r.amount::text,'state',r.state,'occurredAt',r.occurred_at,
     'reconciled',COALESCE((SELECT sum(x.amount) FROM payment_line_allocations x WHERE x.refund_id=r.id),0)::text)
     ORDER BY r.occurred_at,r.id) FROM refunds r WHERE r.payment_id=p.id),'[]'::jsonb)
 FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id AND pl.curriculum_course_version_id IS NOT NULL
 JOIN financial_obligations o ON o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_organization_id=po.buyer_organization_id
 JOIN invoice_lines l ON l.obligation_id=o.id
 JOIN payments p ON p.invoice_id=l.invoice_id AND p.state='settled'
 WHERE p_organization IN (po.buyer_organization_id,po.seller_organization_id)
   AND po.buyer_person_id IS NULL
   AND EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
     AND e.state='applied' AND e.event_kind='payment.settled')
   AND (p_after IS NULL OR p.id>p_after)
 ORDER BY p.id LIMIT p_limit;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.curriculum_payment_refundable(uuid),
 becomuna_auth.request_curriculum_refund(uuid,text,uuid,uuid,uuid,numeric),
 becomuna_auth.read_curriculum_purchase_payments(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.request_curriculum_refund(uuid,text,uuid,uuid,uuid,numeric),
 becomuna_auth.read_curriculum_purchase_payments(uuid,text,uuid,integer,uuid) TO becomuna_app;
