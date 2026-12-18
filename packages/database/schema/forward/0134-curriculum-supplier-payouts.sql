-- Curriculum supplier payouts (WS-CURRICULUM-MARKETPLACE). Becomuna is the
-- merchant of record and pays curriculum suppliers directly.
--
-- 1. Checkout. The buyer organization's finance staff pay the seller's issued
--    curriculum invoice through the platform's hosted checkout. Starting the
--    checkout records who started it; that person is the allocating actor when
--    the verified provider payment is applied. The seller still fulfills.
-- 2. Payout. After the hold, the payment worker transfers each fulfilled,
--    settled, undisputed curriculum sale in one step: the seller receives the
--    sale less the platform fee and the supplier's accepted share, and the
--    supplier receives its share in its own connected account. The supplier
--    payable is marked paid with the transfer. A payable that finance changed
--    to another amount holds the sale for review.
-- 3. Recovery. A later settled refund or lost dispute takes back each party's
--    proportional share (amount times share over gross, rounded down, never
--    more than remains of that transfer). The original paid payable is kept.
-- Existing personal-purchase payouts and their functions are unchanged.

CREATE TABLE public.curriculum_checkouts (
  order_id uuid PRIMARY KEY REFERENCES public.purchase_orders(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  started_by uuid NOT NULL REFERENCES public.persons(id),
  started_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.curriculum_checkouts FROM PUBLIC, becomuna_app;

ALTER TABLE public.seller_transfers
  ADD COLUMN supplier_share numeric(18,6) NOT NULL DEFAULT 0,
  DROP CONSTRAINT seller_transfers_amounts_check,
  ADD CONSTRAINT seller_transfers_amounts_check
    CHECK (gross > 0 AND fee >= 0 AND net > 0 AND supplier_share >= 0
      AND gross = fee + net + supplier_share);

CREATE TABLE public.supplier_transfers (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  seller_transfer_id uuid NOT NULL UNIQUE REFERENCES public.seller_transfers(id),
  payment_id uuid NOT NULL UNIQUE REFERENCES public.payments(id),
  payout_account_id uuid NOT NULL REFERENCES public.seller_payout_accounts(id),
  payable_id uuid NOT NULL UNIQUE REFERENCES public.partner_payables(id),
  external_id text NOT NULL,
  amount numeric(18,6) NOT NULL,
  reversed numeric(18,6) NOT NULL DEFAULT 0,
  currency text NOT NULL REFERENCES public.currencies(code),
  CONSTRAINT supplier_transfers_amount_check CHECK (amount > 0),
  CONSTRAINT supplier_transfers_reversed_check CHECK (reversed >= 0 AND reversed <= amount)
);
CREATE INDEX supplier_transfers_payout_account ON public.supplier_transfers(payout_account_id);
REVOKE ALL ON public.supplier_transfers FROM PUBLIC, becomuna_app;

CREATE TABLE public.supplier_transfer_reversals (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  transfer_id uuid NOT NULL REFERENCES public.supplier_transfers(id),
  refund_id uuid UNIQUE REFERENCES public.refunds(id),
  dispute_id uuid UNIQUE REFERENCES public.payment_disputes(id),
  external_id text,
  amount numeric(18,6) NOT NULL,
  CONSTRAINT supplier_transfer_reversals_amount_check
    CHECK (amount >= 0 AND (amount = 0) = (external_id IS NULL)),
  CONSTRAINT supplier_transfer_reversals_source_check
    CHECK (num_nonnulls(refund_id, dispute_id) = 1)
);
CREATE INDEX supplier_transfer_reversals_transfer ON public.supplier_transfer_reversals(transfer_id);
REVOKE ALL ON public.supplier_transfer_reversals FROM PUBLIC, becomuna_app;

-- Buyer finance: open (or reopen) checkout for an issued, unpaid curriculum
-- invoice. Returns what the hosted checkout must charge.
CREATE FUNCTION becomuna_auth.start_curriculum_checkout(
  p_session uuid, p_digest text, p_organization uuid, p_order uuid)
RETURNS TABLE(order_id uuid, invoice_id uuid, total numeric, currency text, minor_units smallint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
  inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; minor smallint;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance') THEN
    RAISE EXCEPTION 'checkout not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO po FROM purchase_orders x WHERE x.id=p_order FOR UPDATE;
  IF NOT FOUND OR po.buyer_organization_id IS DISTINCT FROM p_organization
     OR po.buyer_person_id IS NOT NULL THEN
    RAISE EXCEPTION 'checkout not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM purchase_order_lines x WHERE x.order_id=po.id)<>1 THEN
    RAISE EXCEPTION 'single-line purchase required' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO pl FROM purchase_order_lines x WHERE x.order_id=po.id;
  IF po.state<>'accepted' OR pl.state<>'open' OR pl.curriculum_course_version_id IS NULL
     OR pl.unit_amount<=0 THEN
    RAISE EXCEPTION 'purchase is not awaiting payment' USING ERRCODE='check_violation';
  END IF;
  SELECT i.* INTO inv FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
   JOIN financial_obligations o ON o.id=l.obligation_id
   WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
     AND o.payer_organization_id=po.buyer_organization_id AND i.state='issued'
     AND i.payer_id=po.buyer_organization_id
   FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'issued invoice required' USING ERRCODE='check_violation';
  END IF;
  SELECT l.* INTO il FROM invoice_lines l WHERE l.invoice_id=inv.id;
  IF (SELECT count(*) FROM invoice_lines x WHERE x.invoice_id=inv.id)<>1
     OR il.amount<>pl.unit_amount OR il.currency<>po.currency
     OR EXISTS(SELECT 1 FROM payments p WHERE p.invoice_id=inv.id)
     OR EXISTS(SELECT 1 FROM payment_line_allocations a WHERE a.invoice_id=inv.id) THEN
    RAISE EXCEPTION 'invoice already has payments' USING ERRCODE='check_violation';
  END IF;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=po.currency;
  INSERT INTO curriculum_checkouts(order_id, invoice_id, started_by)
  VALUES(po.id, inv.id, actor)
  ON CONFLICT ON CONSTRAINT curriculum_checkouts_pkey
  DO UPDATE SET invoice_id=EXCLUDED.invoice_id, started_by=EXCLUDED.started_by, started_at=now();
  RETURN QUERY SELECT po.id, inv.id, il.amount, po.currency, minor;
END $$;

-- The worker's terms now cover a curriculum order whose checkout was started.
-- buyer_kind tells the worker that the seller, not the worker, fulfills it.
DROP FUNCTION becomuna_auth.provider_purchase_terms(uuid);
CREATE FUNCTION becomuna_auth.provider_purchase_terms(p_order uuid)
RETURNS TABLE(order_id uuid,invoice_id uuid,amount numeric,currency text,minor_units smallint,
 order_state text,fulfilled boolean,buyer_kind text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT po.id,i.id,l.amount,po.currency,c.minor_units,po.state,
   EXISTS(SELECT 1 FROM purchase_fulfillments f WHERE f.line_id=pl.id),
   CASE WHEN po.buyer_person_id IS NOT NULL THEN 'person' ELSE 'organization' END
 FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id
 JOIN financial_obligations o ON o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text
   AND (o.payer_person_id=po.buyer_person_id
     OR (po.buyer_person_id IS NULL AND o.payer_person_id IS NULL
       AND o.payer_organization_id=po.buyer_organization_id))
 JOIN invoice_lines l ON l.obligation_id=o.id
 JOIN invoices i ON i.id=l.invoice_id AND i.state='issued'
 JOIN currencies c ON c.code=po.currency
 WHERE po.id=p_order
   AND (po.buyer_person_id IS NOT NULL OR EXISTS(SELECT 1 FROM curriculum_checkouts k
     WHERE k.order_id=po.id AND k.invoice_id=i.id))
   AND (SELECT count(*) FROM purchase_order_lines x WHERE x.order_id=po.id)=1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.provider_purchase_terms(uuid) FROM PUBLIC,becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.provider_purchase_terms(uuid) FROM becomuna_api_runtime;
  END IF;
END $acl$;
GRANT EXECUTE ON FUNCTION becomuna_auth.provider_purchase_terms(uuid) TO becomuna_payment_worker;

-- As 0098, with a curriculum order paid by its buyer organization: the
-- invoice is the organization's, and the person who started the checkout is
-- the allocating actor.
CREATE OR REPLACE FUNCTION becomuna_auth.record_provider_payment(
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
 due numeric; applied numeric; allocator uuid;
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
 IF NOT FOUND OR (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'provider payment order not found' USING ERRCODE='no_data_found';
 END IF;
 IF po.buyer_person_id IS NOT NULL THEN
  allocator := po.buyer_person_id;
 ELSE
  SELECT k.started_by INTO allocator FROM curriculum_checkouts k WHERE k.order_id=po.id;
  IF allocator IS NULL THEN
   RAISE EXCEPTION 'provider payment order not found' USING ERRCODE='no_data_found';
  END IF;
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 SELECT i.* INTO inv FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
  JOIN financial_obligations o ON o.id=l.obligation_id
  WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
    AND (o.payer_person_id=po.buyer_person_id
      OR (po.buyer_person_id IS NULL AND o.payer_person_id IS NULL
        AND o.payer_organization_id=po.buyer_organization_id))
    AND i.state='issued' FOR UPDATE OF i;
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
  VALUES(p_allocation,p_payment,inv.id,il.id,po.currency,applied,now(),allocator,p_allocation);
  RETURN QUERY SELECT p_payment,p_allocation,(SELECT b.outstanding FROM invoice_line_balance(il.id) b),false;
  RETURN;
 END IF;
 RETURN QUERY SELECT p_payment,NULL::uuid,due,false;
END $$;

-- Internal: untransferred settled, fulfilled, undisputed curriculum sales
-- with the amounts each party is paid. Granted to no role.
CREATE FUNCTION becomuna_auth.curriculum_payout_terms(p_provider text, p_account text)
RETURNS TABLE(payment_id uuid, payment_reference text, settled_at timestamptz,
 payout_account_id uuid, destination text, supplier_id uuid, agreement_id uuid,
 supplier_payout_account_id uuid, supplier_destination text, payable_id uuid,
 gross numeric, fee numeric, supplier_share numeric, net numeric,
 currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH sales AS (
  SELECT p.id, p.external_id, p.settled_at, p.currency,
    p.amount - coalesce((SELECT sum(r.amount) FROM refunds r
      WHERE r.payment_id=p.id AND r.state='settled'),0)
      - coalesce((SELECT sum(d.amount) FROM payment_disputes d
      WHERE d.payment_id=p.id AND d.state='lost'),0) AS gross,
    po.seller_organization_id AS seller_id,
    (da.terms->>'supplierId')::uuid AS supplier_id,
    (da.terms->>'revenueShareAgreementId')::uuid AS agreement_id,
    (da.terms->>'supplierShareBps')::integer AS share_bps
  FROM payments p
  JOIN invoice_lines l ON l.invoice_id=p.invoice_id
  JOIN financial_obligations o ON o.id=l.obligation_id
  JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
  JOIN purchase_orders po ON po.id=pl.order_id
    AND o.issuer_id=po.seller_organization_id AND po.buyer_person_id IS NULL
    AND o.payer_organization_id=po.buyer_organization_id
  JOIN distribution_agreements da ON da.id=pl.curriculum_distribution_agreement_id
    AND da.distributor_id=po.seller_organization_id
  WHERE p.provider=p_provider AND p.provider_account=p_account AND p.state='settled'
    AND pl.state='fulfilled' AND pl.curriculum_course_version_id IS NOT NULL
    AND (SELECT count(*) FROM invoice_lines x WHERE x.invoice_id=p.invoice_id)=1
    AND EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
      AND e.state='applied' AND e.event_kind='payment.settled')
    AND NOT EXISTS(SELECT 1 FROM seller_transfers t WHERE t.payment_id=p.id)
    AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.state='pending')
    AND NOT EXISTS(SELECT 1 FROM payment_disputes d WHERE d.payment_id=p.id AND d.closed_at IS NULL)
 ), priced AS (
  SELECT s.*, a.id AS payout_account_id, a.external_id AS destination, c.minor_units,
    trunc(s.gross*a.fee_basis_points/10000, c.minor_units) AS fee,
    round(s.gross*s.share_bps/10000::numeric, c.minor_units) AS supplier_share
  FROM sales s
  JOIN seller_payout_accounts a ON a.organization_id=s.seller_id
    AND a.provider=p_provider AND a.provider_account=p_account AND a.state='active'
  JOIN currencies c ON c.code=s.currency
  WHERE s.share_bps BETWEEN 1 AND 10000 AND s.supplier_id IS NOT NULL
    AND s.supplier_id<>s.seller_id
    AND EXISTS(SELECT 1 FROM revenue_share_agreements r
      JOIN relationships rel ON rel.id=r.relationship_id
      JOIN entity_refs src ON src.id=rel.source_id AND src.organization_id=s.supplier_id
      JOIN entity_refs dst ON dst.id=rel.target_id AND dst.organization_id=s.seller_id
      WHERE r.id=s.agreement_id AND r.curriculum_decision='accepted'
        AND (r.terms->>'supplierShareBps')::integer=s.share_bps)
 )
 SELECT x.id, x.external_id, x.settled_at, x.payout_account_id, x.destination,
   x.supplier_id, x.agreement_id, sa.id, sa.external_id, pp.id,
   x.gross, x.fee, x.supplier_share, x.gross - x.fee - x.supplier_share,
   x.currency, x.minor_units
 FROM priced x
 JOIN seller_payout_accounts sa ON sa.organization_id=x.supplier_id
   AND sa.provider=p_provider AND sa.provider_account=p_account AND sa.state='active'
 LEFT JOIN partner_payables pp ON pp.payment_id=x.id AND pp.agreement_id=x.agreement_id
   AND pp.payee_id=x.supplier_id
 WHERE x.supplier_share > 0 AND x.gross - x.fee - x.supplier_share > 0
   AND (SELECT count(*) FROM partner_payables q WHERE q.payment_id=x.id
     AND q.agreement_id=x.agreement_id AND q.payee_id=x.supplier_id) <= 1
   AND (pp.id IS NULL OR (pp.state IN ('pending','approved')
     AND pp.amount=x.supplier_share AND pp.currency=x.currency))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_payout_terms(text,text) FROM PUBLIC;

-- Worker: curriculum payouts due after the hold, oldest sale first.
CREATE FUNCTION becomuna_auth.pending_curriculum_payouts(
  p_provider text, p_account text, p_hold_hours integer, p_limit integer)
RETURNS TABLE(payment_id uuid, payment_reference text, payout_account_id uuid,
 destination text, supplier_payout_account_id uuid, supplier_destination text,
 gross numeric, fee numeric, supplier_share numeric, net numeric,
 currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT t.payment_id, t.payment_reference, t.payout_account_id, t.destination,
   t.supplier_payout_account_id, t.supplier_destination,
   t.gross, t.fee, t.supplier_share, t.net, t.currency, t.minor_units
 FROM becomuna_auth.curriculum_payout_terms(p_provider, p_account) t
 WHERE t.settled_at <= now() - make_interval(hours => greatest(coalesce(p_hold_hours,0),0))
 ORDER BY t.settled_at, t.payment_id
 LIMIT least(greatest(coalesce(p_limit,50),1),500)
$$;

-- Worker: record both provider transfers of one curriculum sale. The amounts
-- must equal the terms read under the payment lock; a refund or dispute that
-- arrived since the list was read refuses the record, and the provider
-- transfers are then reversed by hand.
CREATE FUNCTION becomuna_auth.record_curriculum_payout(
  p_provider text, p_account text, p_payment uuid,
  p_payout_account uuid, p_reference text,
  p_supplier_payout_account uuid, p_supplier_reference text,
  p_gross numeric, p_fee numeric, p_supplier_share numeric, p_net numeric,
  p_transfer uuid, p_supplier_transfer uuid, p_payable uuid)
RETURNS TABLE(transfer_id uuid, supplier_transfer_id uuid, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE t seller_transfers%ROWTYPE; st supplier_transfers%ROWTYPE; terms record;
  payable partner_payables%ROWTYPE;
BEGIN
  IF p_payment IS NULL OR p_payout_account IS NULL OR p_supplier_payout_account IS NULL
     OR p_transfer IS NULL OR p_supplier_transfer IS NULL OR p_payable IS NULL
     OR coalesce(p_reference,'')!~'^[A-Za-z0-9_]{1,255}$'
     OR coalesce(p_supplier_reference,'')!~'^[A-Za-z0-9_]{1,255}$'
     OR p_reference=p_supplier_reference THEN
    RAISE EXCEPTION 'invalid curriculum payout' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM payments p WHERE p.id=p_payment
    AND p.provider=p_provider AND p.provider_account=p_account FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum payout payment not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT * INTO t FROM seller_transfers x WHERE x.payment_id=p_payment;
  IF FOUND THEN
    SELECT * INTO st FROM supplier_transfers x WHERE x.seller_transfer_id=t.id;
    IF t.external_id IS DISTINCT FROM p_reference OR t.payout_account_id IS DISTINCT FROM p_payout_account
       OR st.external_id IS DISTINCT FROM p_supplier_reference
       OR st.payout_account_id IS DISTINCT FROM p_supplier_payout_account THEN
      RAISE EXCEPTION 'curriculum payout conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT t.id, st.id, true;
    RETURN;
  END IF;
  SELECT * INTO terms FROM becomuna_auth.curriculum_payout_terms(p_provider, p_account) x
   WHERE x.payment_id=p_payment;
  IF NOT FOUND OR terms.payout_account_id IS DISTINCT FROM p_payout_account
     OR terms.supplier_payout_account_id IS DISTINCT FROM p_supplier_payout_account
     OR terms.gross<>p_gross OR terms.fee<>p_fee OR terms.supplier_share<>p_supplier_share
     OR terms.net<>p_net THEN
    RAISE EXCEPTION 'curriculum payout terms mismatch' USING ERRCODE='check_violation';
  END IF;
  IF terms.payable_id IS NOT NULL THEN
    UPDATE partner_payables x SET state='paid' WHERE x.id=terms.payable_id
      AND x.state IN ('pending','approved') AND x.amount=p_supplier_share
    RETURNING * INTO payable;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'curriculum payout terms mismatch' USING ERRCODE='check_violation';
    END IF;
  ELSE
    INSERT INTO partner_payables(id,agreement_id,payment_id,payee_id,amount,currency,state)
    VALUES(p_payable,terms.agreement_id,p_payment,terms.supplier_id,p_supplier_share,terms.currency,'paid')
    RETURNING * INTO payable;
  END IF;
  INSERT INTO seller_transfers(id,payment_id,payout_account_id,external_id,gross,fee,net,
    supplier_share,currency)
  VALUES(p_transfer,p_payment,p_payout_account,p_reference,p_gross,p_fee,p_net,
    p_supplier_share,terms.currency)
  RETURNING * INTO t;
  INSERT INTO supplier_transfers(id,seller_transfer_id,payment_id,payout_account_id,payable_id,
    external_id,amount,currency)
  VALUES(p_supplier_transfer,t.id,p_payment,p_supplier_payout_account,payable.id,
    p_supplier_reference,p_supplier_share,terms.currency)
  RETURNING * INTO st;
  -- Refunds and lost disputes before the transfer are already netted out.
  INSERT INTO seller_transfer_reversals(id,transfer_id,refund_id,external_id,amount)
  SELECT gen_random_uuid(), t.id, r.id, NULL, 0 FROM refunds r WHERE r.payment_id=p_payment;
  INSERT INTO seller_transfer_reversals(id,transfer_id,dispute_id,external_id,amount)
  SELECT gen_random_uuid(), t.id, d.id, NULL, 0 FROM payment_disputes d
   WHERE d.payment_id=p_payment AND d.state='lost';
  INSERT INTO supplier_transfer_reversals(id,transfer_id,refund_id,external_id,amount)
  SELECT gen_random_uuid(), st.id, r.id, NULL, 0 FROM refunds r WHERE r.payment_id=p_payment;
  INSERT INTO supplier_transfer_reversals(id,transfer_id,dispute_id,external_id,amount)
  SELECT gen_random_uuid(), st.id, d.id, NULL, 0 FROM payment_disputes d
   WHERE d.payment_id=p_payment AND d.state='lost';
  RETURN QUERY SELECT t.id, st.id, false;
END $$;

-- Worker: the supplier's share of settled refunds and lost disputes of
-- transferred sales, not yet taken back. The seller's share is taken back by
-- the existing seller reversal functions.
CREATE FUNCTION becomuna_auth.pending_supplier_reversals(
  p_provider text, p_account text, p_limit integer)
RETURNS TABLE(source text, source_id uuid, transfer_id uuid, transfer_reference text,
 amount numeric, currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT x.source, x.source_id, st.id, st.external_id,
   least(trunc(x.amount*st.amount/t.gross, c.minor_units), st.amount - st.reversed),
   st.currency, c.minor_units
 FROM (
   SELECT 'refund'::text AS source, r.id AS source_id, r.payment_id, r.amount,
     r.occurred_at AS at
   FROM refunds r WHERE r.state='settled'
     AND NOT EXISTS(SELECT 1 FROM supplier_transfer_reversals v WHERE v.refund_id=r.id)
   UNION ALL
   SELECT 'dispute', d.id, d.payment_id, d.amount, d.closed_at
   FROM payment_disputes d WHERE d.state='lost'
     AND NOT EXISTS(SELECT 1 FROM supplier_transfer_reversals v WHERE v.dispute_id=d.id)
 ) x
 JOIN supplier_transfers st ON st.payment_id=x.payment_id
 JOIN seller_transfers t ON t.id=st.seller_transfer_id
 JOIN seller_payout_accounts a ON a.id=st.payout_account_id
   AND a.provider=p_provider AND a.provider_account=p_account
 JOIN currencies c ON c.code=st.currency
 ORDER BY x.at, x.source_id
 LIMIT least(greatest(coalesce(p_limit,50),1),500)
$$;

CREATE FUNCTION becomuna_auth.record_supplier_reversal(
  p_provider text, p_account text, p_source text, p_source_id uuid, p_reference text,
  p_amount numeric, p_reversal uuid)
RETURNS TABLE(reversal_id uuid, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE st supplier_transfers%ROWTYPE; t seller_transfers%ROWTYPE;
  v supplier_transfer_reversals%ROWTYPE; payment uuid; taken numeric;
  minor smallint; expected numeric;
BEGIN
  IF p_source NOT IN ('refund','dispute') OR p_source_id IS NULL OR p_reversal IS NULL
     OR p_amount IS NULL OR p_amount<0 OR (p_amount=0) <> (p_reference IS NULL)
     OR (p_reference IS NOT NULL AND p_reference!~'^[A-Za-z0-9_]{1,255}$') THEN
    RAISE EXCEPTION 'invalid supplier reversal' USING ERRCODE='check_violation';
  END IF;
  IF p_source='refund' THEN
    SELECT r.payment_id, r.amount INTO payment, taken FROM refunds r
     WHERE r.id=p_source_id AND r.state='settled';
  ELSE
    SELECT d.payment_id, d.amount INTO payment, taken FROM payment_disputes d
     WHERE d.id=p_source_id AND d.state='lost';
  END IF;
  IF payment IS NULL THEN
    RAISE EXCEPTION 'supplier reversal source not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT x.* INTO st FROM supplier_transfers x
   JOIN seller_payout_accounts a ON a.id=x.payout_account_id
     AND a.provider=p_provider AND a.provider_account=p_account
   WHERE x.payment_id=payment FOR UPDATE OF x;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'supplier reversal transfer not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT * INTO v FROM supplier_transfer_reversals x
   WHERE (p_source='refund' AND x.refund_id=p_source_id)
      OR (p_source='dispute' AND x.dispute_id=p_source_id);
  IF FOUND THEN
    IF v.external_id IS DISTINCT FROM p_reference OR v.amount<>p_amount THEN
      RAISE EXCEPTION 'supplier reversal conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v.id, true;
    RETURN;
  END IF;
  SELECT * INTO t FROM seller_transfers x WHERE x.id=st.seller_transfer_id;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=st.currency;
  expected := least(trunc(taken*st.amount/t.gross, minor), st.amount - st.reversed);
  IF expected<>p_amount THEN
    RAISE EXCEPTION 'supplier reversal terms mismatch' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO supplier_transfer_reversals(id,transfer_id,refund_id,dispute_id,external_id,amount)
  VALUES(p_reversal,st.id,
    CASE WHEN p_source='refund' THEN p_source_id END,
    CASE WHEN p_source='dispute' THEN p_source_id END,
    p_reference,p_amount) RETURNING * INTO v;
  UPDATE supplier_transfers x SET reversed=x.reversed+p_amount WHERE x.id=st.id;
  RETURN QUERY SELECT v.id, false;
END $$;

-- Finance reads. The seller statement adds the supplier's share of each sale;
-- the supplier statement lists what Becomuna paid the organization.
DROP FUNCTION becomuna_auth.organization_seller_transfers(uuid,integer);
CREATE FUNCTION becomuna_auth.organization_seller_transfers(p_organization uuid, p_limit integer)
RETURNS TABLE(transfer_id uuid, order_id uuid, payment_reference text, transfer_reference text,
 gross numeric, fee numeric, net numeric, reversed numeric, currency text, created_at timestamptz,
 supplier_share numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT t.id, po.id, p.external_id, t.external_id, t.gross, t.fee, t.net, t.reversed,
   t.currency, t.created_at, t.supplier_share
 FROM seller_transfers t
 JOIN seller_payout_accounts a ON a.id=t.payout_account_id
 JOIN payments p ON p.id=t.payment_id
 JOIN LATERAL (
   SELECT po.id FROM invoice_lines l
   JOIN financial_obligations o ON o.id=l.obligation_id
   JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
   JOIN purchase_orders po ON po.id=pl.order_id AND o.issuer_id=po.seller_organization_id
   WHERE l.invoice_id=p.invoice_id ORDER BY po.id LIMIT 1
 ) po ON true
 WHERE a.organization_id=p_organization
   AND (becomuna_auth.actor_has_seller_finance(p_organization,'read_finance')
     OR becomuna_auth.actor_has_seller_finance(p_organization,'write_finance'))
 ORDER BY t.created_at DESC, t.id
 LIMIT least(greatest(coalesce(p_limit,50),1),200)
$$;

CREATE FUNCTION becomuna_auth.organization_supplier_transfers(p_organization uuid, p_limit integer)
RETURNS TABLE(transfer_id uuid, order_id uuid, payable_id uuid, distributor_id uuid,
 course_version_id uuid, title text, transfer_reference text, amount numeric,
 reversed numeric, currency text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT st.id, po.id, st.payable_id, po.seller_organization_id, cv.id, cv.title,
   st.external_id, st.amount, st.reversed, st.currency, st.created_at
 FROM supplier_transfers st
 JOIN seller_payout_accounts a ON a.id=st.payout_account_id
 JOIN payments p ON p.id=st.payment_id
 JOIN invoice_lines l ON l.invoice_id=p.invoice_id
 JOIN financial_obligations o ON o.id=l.obligation_id
 JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
 JOIN purchase_orders po ON po.id=pl.order_id AND o.issuer_id=po.seller_organization_id
 JOIN course_versions cv ON cv.id=pl.curriculum_course_version_id
 WHERE a.organization_id=p_organization
   AND (becomuna_auth.actor_has_seller_finance(p_organization,'read_finance')
     OR becomuna_auth.actor_has_seller_finance(p_organization,'write_finance'))
 ORDER BY st.created_at DESC, st.id
 LIMIT least(greatest(coalesce(p_limit,50),1),200)
$$;

REVOKE ALL ON FUNCTION
  becomuna_auth.start_curriculum_checkout(uuid,text,uuid,uuid),
  becomuna_auth.pending_curriculum_payouts(text,text,integer,integer),
  becomuna_auth.record_curriculum_payout(text,text,uuid,uuid,text,uuid,text,numeric,numeric,numeric,numeric,uuid,uuid,uuid),
  becomuna_auth.pending_supplier_reversals(text,text,integer),
  becomuna_auth.record_supplier_reversal(text,text,text,uuid,text,numeric,uuid),
  becomuna_auth.organization_seller_transfers(uuid,integer),
  becomuna_auth.organization_supplier_transfers(uuid,integer)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.pending_curriculum_payouts(text,text,integer,integer),
  becomuna_auth.record_curriculum_payout(text,text,uuid,uuid,text,uuid,text,numeric,numeric,numeric,numeric,uuid,uuid,uuid),
  becomuna_auth.pending_supplier_reversals(text,text,integer),
  becomuna_auth.record_supplier_reversal(text,text,text,uuid,text,numeric,uuid)
TO becomuna_payment_worker;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.start_curriculum_checkout(uuid,text,uuid,uuid),
  becomuna_auth.organization_seller_transfers(uuid,integer),
  becomuna_auth.organization_supplier_transfers(uuid,integer)
TO becomuna_app;
