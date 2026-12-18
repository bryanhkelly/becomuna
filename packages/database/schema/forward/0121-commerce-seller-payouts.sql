-- Commerce seller payouts (WS-COMMERCE). Becomuna is the merchant of record:
-- buyers pay the platform provider account, and each seller organization is
-- paid out through its own connected provider account ("separate charges and
-- transfers"). Seller finance opens the connected account and completes the
-- provider's onboarding; the platform fee rate is server configuration copied
-- onto the account when it is opened, never request input. The payment worker
-- refreshes account status, transfers the net of each settled, fulfilled,
-- undisputed sale after a hold, and reverses the seller's share of each later
-- refund. Finance reads its own statement. Nothing here changes access,
-- allocations or the buyer's ledger.
CREATE TABLE public.seller_payout_accounts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  provider text NOT NULL,
  provider_account text NOT NULL,
  external_id text NOT NULL,
  state text NOT NULL,
  payouts_enabled boolean NOT NULL DEFAULT false,
  fee_basis_points integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_payout_accounts_state_check
    CHECK (state IN ('onboarding', 'restricted', 'active')),
  CONSTRAINT seller_payout_accounts_fee_basis_points_check
    CHECK (fee_basis_points BETWEEN 0 AND 10000),
  CONSTRAINT seller_payout_accounts_active_check
    CHECK ((state = 'active') = payouts_enabled),
  UNIQUE (organization_id, provider, provider_account),
  UNIQUE (provider, provider_account, external_id)
);
REVOKE ALL ON public.seller_payout_accounts FROM PUBLIC, becomuna_app;

CREATE TABLE public.seller_transfers (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid NOT NULL UNIQUE REFERENCES public.payments(id),
  payout_account_id uuid NOT NULL REFERENCES public.seller_payout_accounts(id),
  external_id text NOT NULL,
  gross numeric(18,6) NOT NULL,
  fee numeric(18,6) NOT NULL,
  net numeric(18,6) NOT NULL,
  reversed numeric(18,6) NOT NULL DEFAULT 0,
  currency text NOT NULL,
  CONSTRAINT seller_transfers_amounts_check
    CHECK (gross > 0 AND fee >= 0 AND net > 0 AND gross = fee + net),
  CONSTRAINT seller_transfers_reversed_check
    CHECK (reversed >= 0 AND reversed <= net)
);
CREATE INDEX seller_transfers_payout_account ON public.seller_transfers(payout_account_id);
REVOKE ALL ON public.seller_transfers FROM PUBLIC, becomuna_app;

-- One row per refund of a transferred payment. Refunds that existed when the
-- transfer was made were already netted out of it and are recorded with no
-- amount and no provider reference.
CREATE TABLE public.seller_transfer_reversals (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  transfer_id uuid NOT NULL REFERENCES public.seller_transfers(id),
  refund_id uuid NOT NULL UNIQUE REFERENCES public.refunds(id),
  external_id text,
  amount numeric(18,6) NOT NULL,
  CONSTRAINT seller_transfer_reversals_amount_check
    CHECK (amount >= 0 AND (amount = 0) = (external_id IS NULL))
);
CREATE INDEX seller_transfer_reversals_transfer ON public.seller_transfer_reversals(transfer_id);
REVOKE ALL ON public.seller_transfer_reversals FROM PUBLIC, becomuna_app;

-- Internal: untransferred settled, fulfilled, undisputed online sales of
-- sellers with an active payout account in this provider scope, with the
-- amounts a transfer must carry. Granted to no role.
CREATE FUNCTION becomuna_auth.seller_transfer_terms(p_provider text, p_account text)
RETURNS TABLE(payment_id uuid, payment_reference text, settled_at timestamptz,
 payout_account_id uuid, destination text, gross numeric, fee numeric, net numeric,
 currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH sales AS (
  SELECT DISTINCT ON (p.id) p.id, p.external_id, p.settled_at, p.currency,
    p.amount - coalesce((SELECT sum(r.amount) FROM refunds r
      WHERE r.payment_id=p.id AND r.state='settled'),0) AS gross,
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
    AND NOT EXISTS(SELECT 1 FROM payment_disputes d WHERE d.payment_id=p.id)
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
REVOKE ALL ON FUNCTION becomuna_auth.seller_transfer_terms(text,text) FROM PUBLIC;

-- Worker: transfers due after the hold, oldest sale first.
CREATE FUNCTION becomuna_auth.pending_seller_transfers(
  p_provider text, p_account text, p_hold_hours integer, p_limit integer)
RETURNS TABLE(payment_id uuid, payment_reference text, payout_account_id uuid,
 destination text, gross numeric, fee numeric, net numeric, currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT t.payment_id, t.payment_reference, t.payout_account_id, t.destination,
   t.gross, t.fee, t.net, t.currency, t.minor_units
 FROM becomuna_auth.seller_transfer_terms(p_provider, p_account) t
 WHERE t.settled_at <= now() - make_interval(hours => greatest(coalesce(p_hold_hours,0),0))
 ORDER BY t.settled_at, t.payment_id
 LIMIT least(greatest(coalesce(p_limit,50),1),500)
$$;

-- Worker: record a provider transfer. The amounts must equal the terms read
-- under the payment lock, so a refund or dispute that arrived since the list
-- was read refuses the record; the provider transfer is then reversed by hand.
CREATE FUNCTION becomuna_auth.record_seller_transfer(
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
  RETURN QUERY SELECT t.id, false;
END $$;

-- Worker: settled refunds of transferred payments whose seller share is not
-- yet reversed. The share is the refund times net over gross, rounded down,
-- and never more than what remains of the transfer.
CREATE FUNCTION becomuna_auth.pending_transfer_reversals(
  p_provider text, p_account text, p_limit integer)
RETURNS TABLE(refund_id uuid, transfer_id uuid, transfer_reference text,
 amount numeric, currency text, minor_units smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.id, t.id, t.external_id,
   least(trunc(r.amount*t.net/t.gross, c.minor_units), t.net - t.reversed),
   t.currency, c.minor_units
 FROM refunds r
 JOIN seller_transfers t ON t.payment_id=r.payment_id
 JOIN seller_payout_accounts a ON a.id=t.payout_account_id
   AND a.provider=p_provider AND a.provider_account=p_account
 JOIN currencies c ON c.code=t.currency
 WHERE r.state='settled'
   AND NOT EXISTS(SELECT 1 FROM seller_transfer_reversals v WHERE v.refund_id=r.id)
 ORDER BY r.occurred_at, r.id
 LIMIT least(greatest(coalesce(p_limit,50),1),500)
$$;

CREATE FUNCTION becomuna_auth.record_transfer_reversal(
  p_provider text, p_account text, p_refund uuid, p_reference text,
  p_amount numeric, p_reversal uuid)
RETURNS TABLE(reversal_id uuid, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE t seller_transfers%ROWTYPE; v seller_transfer_reversals%ROWTYPE;
  rf refunds%ROWTYPE; minor smallint; expected numeric;
BEGIN
  IF p_refund IS NULL OR p_reversal IS NULL OR p_amount IS NULL OR p_amount<0
     OR (p_amount=0) <> (p_reference IS NULL)
     OR (p_reference IS NOT NULL AND p_reference!~'^[A-Za-z0-9_]{1,255}$') THEN
    RAISE EXCEPTION 'invalid transfer reversal' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO rf FROM refunds r WHERE r.id=p_refund AND r.state='settled';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transfer reversal refund not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT x.* INTO t FROM seller_transfers x
   JOIN seller_payout_accounts a ON a.id=x.payout_account_id
     AND a.provider=p_provider AND a.provider_account=p_account
   WHERE x.payment_id=rf.payment_id FOR UPDATE OF x;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transfer reversal transfer not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT * INTO v FROM seller_transfer_reversals x WHERE x.refund_id=p_refund;
  IF FOUND THEN
    IF v.external_id IS DISTINCT FROM p_reference OR v.amount<>p_amount THEN
      RAISE EXCEPTION 'transfer reversal conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v.id, true;
    RETURN;
  END IF;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=t.currency;
  expected := least(trunc(rf.amount*t.net/t.gross, minor), t.net - t.reversed);
  IF expected<>p_amount THEN
    RAISE EXCEPTION 'transfer reversal terms mismatch' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO seller_transfer_reversals(id,transfer_id,refund_id,external_id,amount)
  VALUES(p_reversal,t.id,p_refund,p_reference,p_amount) RETURNING * INTO v;
  UPDATE seller_transfers x SET reversed=x.reversed+p_amount WHERE x.id=t.id;
  RETURN QUERY SELECT v.id, false;
END $$;

-- Worker: connected accounts to read back (not yet active, or stale).
CREATE FUNCTION becomuna_auth.seller_payout_accounts_to_refresh(
  p_provider text, p_account text, p_limit integer)
RETURNS TABLE(external_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.external_id FROM seller_payout_accounts a
 WHERE a.provider=p_provider AND a.provider_account=p_account
   AND (a.state<>'active' OR a.updated_at < now() - interval '1 day')
 ORDER BY a.updated_at, a.id
 LIMIT least(greatest(coalesce(p_limit,50),1),500)
$$;

CREATE FUNCTION becomuna_auth.record_seller_payout_account_status(
  p_provider text, p_account text, p_reference text,
  p_payouts_enabled boolean, p_details_submitted boolean)
RETURNS TABLE(account_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE a seller_payout_accounts%ROWTYPE;
BEGIN
  IF p_payouts_enabled IS NULL OR p_details_submitted IS NULL THEN
    RAISE EXCEPTION 'invalid payout account status' USING ERRCODE='check_violation';
  END IF;
  UPDATE seller_payout_accounts x
     SET payouts_enabled=p_payouts_enabled,
         state=CASE WHEN p_payouts_enabled THEN 'active'
                    WHEN p_details_submitted THEN 'restricted' ELSE 'onboarding' END,
         updated_at=now()
   WHERE x.provider=p_provider AND x.provider_account=p_account AND x.external_id=p_reference
   RETURNING * INTO a;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout account not found' USING ERRCODE='no_data_found';
  END IF;
  RETURN QUERY SELECT a.id, a.state;
END $$;

-- Finance: record the connected account opened for the organization. One per
-- organization and provider scope; replaying the same account is harmless.
CREATE FUNCTION becomuna_auth.record_seller_payout_account(
  p_session uuid, p_digest text, p_organization uuid, p_provider text,
  p_account text, p_reference text, p_fee_basis_points integer, p_id uuid)
RETURNS TABLE(account_id uuid, external_id text, state text, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE a seller_payout_accounts%ROWTYPE;
BEGIN
  IF p_organization IS NULL OR p_id IS NULL
     OR coalesce(p_provider,'')!~'^[a-z][a-z0-9_]{1,31}$'
     OR coalesce(p_account,'')='' OR length(p_account)>255
     OR coalesce(p_reference,'')!~'^[A-Za-z0-9_]{1,255}$'
     OR p_fee_basis_points IS NULL OR p_fee_basis_points NOT BETWEEN 0 AND 10000 THEN
    RAISE EXCEPTION 'invalid payout account' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.require_finance_actor(p_session,p_digest,p_organization);
  PERFORM pg_advisory_xact_lock(hashtextextended('payout-account:'||p_organization::text||':'||p_provider||':'||p_account,0));
  SELECT * INTO a FROM seller_payout_accounts x
   WHERE x.organization_id=p_organization AND x.provider=p_provider AND x.provider_account=p_account;
  IF FOUND THEN
    IF a.external_id IS DISTINCT FROM p_reference THEN
      RAISE EXCEPTION 'payout account conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT a.id, a.external_id, a.state, true;
    RETURN;
  END IF;
  INSERT INTO seller_payout_accounts(id,organization_id,provider,provider_account,external_id,
    state,payouts_enabled,fee_basis_points)
  VALUES(p_id,p_organization,p_provider,p_account,p_reference,'onboarding',false,p_fee_basis_points)
  RETURNING * INTO a;
  RETURN QUERY SELECT a.id, a.external_id, a.state, false;
END $$;

-- Finance authority over a seller organization, as require_finance_actor
-- grants it: on the organization or through a role on one of its operations.
CREATE FUNCTION becomuna_auth.actor_has_seller_finance(p_organization uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.actor_has_organization_permission(p_organization,p_permission)
   OR EXISTS(SELECT 1 FROM operations operation
     WHERE operation.operator_id=p_organization
       AND becomuna_auth.has_role_permission(operation.id,NULL,NULL,p_permission))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_seller_finance(uuid,text) FROM PUBLIC;

-- Asked before a provider account is opened, so none is opened for anyone
-- without finance authority over the organization.
CREATE FUNCTION becomuna_auth.can_manage_payouts(p_organization uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.actor_has_seller_finance(p_organization,'write_finance')
$$;

-- Finance reads: the organization's payout account and its statement.
CREATE FUNCTION becomuna_auth.organization_payout_account(
  p_organization uuid, p_provider text, p_account text)
RETURNS TABLE(account_id uuid, external_id text, state text, payouts_enabled boolean,
 fee_basis_points integer, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.id, a.external_id, a.state, a.payouts_enabled, a.fee_basis_points, a.updated_at
 FROM seller_payout_accounts a
 WHERE a.organization_id=p_organization AND a.provider=p_provider AND a.provider_account=p_account
   AND (becomuna_auth.actor_has_seller_finance(p_organization,'read_finance')
     OR becomuna_auth.actor_has_seller_finance(p_organization,'write_finance'))
$$;

CREATE FUNCTION becomuna_auth.organization_seller_transfers(p_organization uuid, p_limit integer)
RETURNS TABLE(transfer_id uuid, order_id uuid, payment_reference text, transfer_reference text,
 gross numeric, fee numeric, net numeric, reversed numeric, currency text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT t.id, po.id, p.external_id, t.external_id, t.gross, t.fee, t.net, t.reversed,
   t.currency, t.created_at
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

REVOKE ALL ON FUNCTION
  becomuna_auth.pending_seller_transfers(text,text,integer,integer),
  becomuna_auth.record_seller_transfer(text,text,uuid,uuid,text,numeric,numeric,numeric,uuid),
  becomuna_auth.pending_transfer_reversals(text,text,integer),
  becomuna_auth.record_transfer_reversal(text,text,uuid,text,numeric,uuid),
  becomuna_auth.seller_payout_accounts_to_refresh(text,text,integer),
  becomuna_auth.record_seller_payout_account_status(text,text,text,boolean,boolean),
  becomuna_auth.record_seller_payout_account(uuid,text,uuid,text,text,text,integer,uuid),
  becomuna_auth.organization_payout_account(uuid,text,text),
  becomuna_auth.organization_seller_transfers(uuid,integer),
  becomuna_auth.can_manage_payouts(uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.pending_seller_transfers(text,text,integer,integer),
  becomuna_auth.record_seller_transfer(text,text,uuid,uuid,text,numeric,numeric,numeric,uuid),
  becomuna_auth.pending_transfer_reversals(text,text,integer),
  becomuna_auth.record_transfer_reversal(text,text,uuid,text,numeric,uuid),
  becomuna_auth.seller_payout_accounts_to_refresh(text,text,integer),
  becomuna_auth.record_seller_payout_account_status(text,text,text,boolean,boolean)
TO becomuna_payment_worker;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.record_seller_payout_account(uuid,text,uuid,text,text,text,integer,uuid),
  becomuna_auth.organization_payout_account(uuid,text,text),
  becomuna_auth.organization_seller_transfers(uuid,integer),
  becomuna_auth.can_manage_payouts(uuid)
TO becomuna_app;
