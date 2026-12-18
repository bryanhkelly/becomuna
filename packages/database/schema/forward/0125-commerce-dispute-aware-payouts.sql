-- Commerce dispute-aware payouts (WS-COMMERCE). 0121 held every payment with
-- any dispute from payout, so a sale whose dispute was won, prevented or
-- closed as a warning was never paid out. Now only an open dispute holds a
-- payout; a lost dispute is netted out of the transfer like a settled refund;
-- and a dispute lost after the transfer takes back the seller's share
-- (dispute amount times net over gross, rounded down, at most what remains
-- of the transfer). The platform keeps the provider's dispute fee.
ALTER TABLE public.seller_transfer_reversals
  ALTER COLUMN refund_id DROP NOT NULL,
  ADD COLUMN dispute_id uuid UNIQUE REFERENCES public.payment_disputes(id),
  ADD CONSTRAINT seller_transfer_reversals_source_check
    CHECK (num_nonnulls(refund_id, dispute_id) = 1);

CREATE OR REPLACE FUNCTION becomuna_auth.seller_transfer_terms(p_provider text, p_account text)
RETURNS TABLE(payment_id uuid, payment_reference text, settled_at timestamptz,
 payout_account_id uuid, destination text, gross numeric, fee numeric, net numeric,
 currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH sales AS (
  SELECT DISTINCT ON (p.id) p.id, p.external_id, p.settled_at, p.currency,
    p.amount - coalesce((SELECT sum(r.amount) FROM refunds r
      WHERE r.payment_id=p.id AND r.state='settled'),0)
      - coalesce((SELECT sum(d.amount) FROM payment_disputes d
      WHERE d.payment_id=p.id AND d.state='lost'),0) AS gross,
    po.seller_organization_id AS organization_id
  FROM payments p
  JOIN invoice_lines l ON l.invoice_id=p.invoice_id
  JOIN financial_obligations o ON o.id=l.obligation_id
  JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
  JOIN purchase_orders po ON po.id=pl.order_id
    AND o.issuer_id=po.seller_organization_id AND o.payer_person_id=po.buyer_person_id
  WHERE p.provider=p_provider AND p.provider_account=p_account AND p.state='settled'
    AND pl.state='fulfilled'
    AND EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
      AND e.state='applied' AND e.event_kind='payment.settled')
    AND NOT EXISTS(SELECT 1 FROM seller_transfers t WHERE t.payment_id=p.id)
    AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.state='pending')
    AND NOT EXISTS(SELECT 1 FROM payment_disputes d WHERE d.payment_id=p.id AND d.closed_at IS NULL)
  ORDER BY p.id
 )
 SELECT s.id, s.external_id, s.settled_at, a.id, a.external_id, s.gross,
   trunc(s.gross*a.fee_basis_points/10000, c.minor_units),
   s.gross - trunc(s.gross*a.fee_basis_points/10000, c.minor_units),
   s.currency, c.minor_units
 FROM sales s
 JOIN seller_payout_accounts a ON a.organization_id=s.organization_id
   AND a.provider=p_provider AND a.provider_account=p_account AND a.state='active'
 JOIN currencies c ON c.code=s.currency
 WHERE s.gross - trunc(s.gross*a.fee_basis_points/10000, c.minor_units) > 0
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_seller_transfer(
  p_provider text, p_account text, p_payment uuid, p_payout_account uuid,
  p_reference text, p_gross numeric, p_fee numeric, p_net numeric, p_transfer uuid)
RETURNS TABLE(transfer_id uuid, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE t seller_transfers%ROWTYPE; terms record;
BEGIN
  IF p_payment IS NULL OR p_payout_account IS NULL OR p_transfer IS NULL
     OR coalesce(p_reference,'')!~'^[A-Za-z0-9_]{1,255}$' THEN
    RAISE EXCEPTION 'invalid seller transfer' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM payments p WHERE p.id=p_payment
    AND p.provider=p_provider AND p.provider_account=p_account FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'seller transfer payment not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT * INTO t FROM seller_transfers x WHERE x.payment_id=p_payment;
  IF FOUND THEN
    IF t.external_id IS DISTINCT FROM p_reference OR t.payout_account_id IS DISTINCT FROM p_payout_account THEN
      RAISE EXCEPTION 'seller transfer conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT t.id, true;
    RETURN;
  END IF;
  SELECT * INTO terms FROM becomuna_auth.seller_transfer_terms(p_provider, p_account) x
   WHERE x.payment_id=p_payment;
  IF NOT FOUND OR terms.payout_account_id IS DISTINCT FROM p_payout_account
     OR terms.gross<>p_gross OR terms.fee<>p_fee OR terms.net<>p_net THEN
    RAISE EXCEPTION 'seller transfer terms mismatch' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO seller_transfers(id,payment_id,payout_account_id,external_id,gross,fee,net,currency)
  VALUES(p_transfer,p_payment,p_payout_account,p_reference,p_gross,p_fee,p_net,terms.currency)
  RETURNING * INTO t;
  INSERT INTO seller_transfer_reversals(id,transfer_id,refund_id,external_id,amount)
  SELECT gen_random_uuid(), t.id, r.id, NULL, 0 FROM refunds r WHERE r.payment_id=p_payment;
  INSERT INTO seller_transfer_reversals(id,transfer_id,dispute_id,external_id,amount)
  SELECT gen_random_uuid(), t.id, d.id, NULL, 0 FROM payment_disputes d
   WHERE d.payment_id=p_payment AND d.state='lost';
  RETURN QUERY SELECT t.id, false;
END $$;

-- Worker: lost disputes of transferred payments whose seller share is not
-- yet taken back.
CREATE FUNCTION becomuna_auth.pending_dispute_reversals(
  p_provider text, p_account text, p_limit integer)
RETURNS TABLE(dispute_id uuid, transfer_id uuid, transfer_reference text,
 amount numeric, currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id, t.id, t.external_id,
   least(trunc(d.amount*t.net/t.gross, c.minor_units), t.net - t.reversed),
   t.currency, c.minor_units
 FROM payment_disputes d
 JOIN seller_transfers t ON t.payment_id=d.payment_id
 JOIN seller_payout_accounts a ON a.id=t.payout_account_id
   AND a.provider=p_provider AND a.provider_account=p_account
 JOIN currencies c ON c.code=t.currency
 WHERE d.state='lost'
   AND NOT EXISTS(SELECT 1 FROM seller_transfer_reversals v WHERE v.dispute_id=d.id)
 ORDER BY d.closed_at, d.id
 LIMIT least(greatest(coalesce(p_limit,50),1),500)
$$;

CREATE FUNCTION becomuna_auth.record_dispute_reversal(
  p_provider text, p_account text, p_dispute uuid, p_reference text,
  p_amount numeric, p_reversal uuid)
RETURNS TABLE(reversal_id uuid, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE t seller_transfers%ROWTYPE; v seller_transfer_reversals%ROWTYPE;
  dp payment_disputes%ROWTYPE; minor smallint; expected numeric;
BEGIN
  IF p_dispute IS NULL OR p_reversal IS NULL OR p_amount IS NULL OR p_amount<0
     OR (p_amount=0) <> (p_reference IS NULL)
     OR (p_reference IS NOT NULL AND p_reference!~'^[A-Za-z0-9_]{1,255}$') THEN
    RAISE EXCEPTION 'invalid transfer reversal' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO dp FROM payment_disputes x WHERE x.id=p_dispute AND x.state='lost';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transfer reversal dispute not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT x.* INTO t FROM seller_transfers x
   JOIN seller_payout_accounts a ON a.id=x.payout_account_id
     AND a.provider=p_provider AND a.provider_account=p_account
   WHERE x.payment_id=dp.payment_id FOR UPDATE OF x;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transfer reversal transfer not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT * INTO v FROM seller_transfer_reversals x WHERE x.dispute_id=p_dispute;
  IF FOUND THEN
    IF v.external_id IS DISTINCT FROM p_reference OR v.amount<>p_amount THEN
      RAISE EXCEPTION 'transfer reversal conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v.id, true;
    RETURN;
  END IF;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=t.currency;
  expected := least(trunc(dp.amount*t.net/t.gross, minor), t.net - t.reversed);
  IF expected<>p_amount THEN
    RAISE EXCEPTION 'transfer reversal terms mismatch' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO seller_transfer_reversals(id,transfer_id,dispute_id,external_id,amount)
  VALUES(p_reversal,t.id,p_dispute,p_reference,p_amount) RETURNING * INTO v;
  UPDATE seller_transfers x SET reversed=x.reversed+p_amount WHERE x.id=t.id;
  RETURN QUERY SELECT v.id, false;
END $$;

REVOKE ALL ON FUNCTION
  becomuna_auth.pending_dispute_reversals(text,text,integer),
  becomuna_auth.record_dispute_reversal(text,text,uuid,text,numeric,uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.pending_dispute_reversals(text,text,integer),
  becomuna_auth.record_dispute_reversal(text,text,uuid,text,numeric,uuid)
TO becomuna_payment_worker;
