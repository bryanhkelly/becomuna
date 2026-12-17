-- Commerce payment disputes (WS-COMMERCE). Becomuna is the merchant of record,
-- so every chargeback against a provider payment is its liability. The payment
-- worker records the provider's current dispute state, read back from the
-- provider and matched to a recorded settled payment; finance sees disputes
-- of its own organization's sales. Recording a dispute never changes access or
-- allocations: a lost dispute is reconciled by finance like a refund.
CREATE TABLE public.payment_disputes (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid NOT NULL REFERENCES public.payments(id),
  provider text NOT NULL,
  provider_account text NOT NULL,
  external_id text NOT NULL,
  amount numeric(18,6) NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  reason text NOT NULL CHECK (reason ~ '^[a-z_]{1,64}$'),
  state text NOT NULL CHECK (state IN (
    'warning_needs_response', 'warning_under_review', 'warning_closed',
    'needs_response', 'under_review', 'won', 'lost', 'prevented')),
  evidence_due_by timestamptz,
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((closed_at IS NOT NULL) = (state IN ('warning_closed', 'won', 'lost', 'prevented'))),
  UNIQUE (provider, provider_account, external_id)
);
CREATE INDEX payment_disputes_payment ON public.payment_disputes(payment_id);
REVOKE ALL ON public.payment_disputes FROM PUBLIC, becomuna_app;

-- Worker command: the dispute and its payment come from a provider readback.
-- Events may arrive out of order; the readback is the provider's current state.
CREATE FUNCTION becomuna_auth.record_provider_dispute(
  p_provider text, p_account text, p_event_id text, p_payload_digest text,
  p_payment_reference text, p_dispute_reference text, p_amount_minor bigint,
  p_currency text, p_reason text, p_state text, p_evidence_due_by timestamptz,
  p_event uuid, p_dispute uuid
) RETURNS TABLE(dispute_id uuid, state text, replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  pay payments%ROWTYPE; ev payment_provider_events%ROWTYPE;
  d payment_disputes%ROWTYPE; closed boolean; minor smallint; v_amount numeric;
BEGIN
  IF coalesce(p_provider,'')!~'^[a-z][a-z0-9_]{1,31}$' OR coalesce(p_account,'')='' OR length(p_account)>255
     OR coalesce(p_event_id,'')='' OR length(p_event_id)>255
     OR coalesce(p_payload_digest,'')!~'^[a-f0-9]{64}$'
     OR coalesce(p_payment_reference,'')='' OR length(p_payment_reference)>255
     OR coalesce(p_dispute_reference,'')='' OR length(p_dispute_reference)>255
     OR p_amount_minor IS NULL OR p_amount_minor<=0 OR p_currency IS NULL
     OR coalesce(p_reason,'')!~'^[a-z_]{1,64}$'
     OR p_state IS NULL OR p_state NOT IN ('warning_needs_response','warning_under_review','warning_closed',
       'needs_response','under_review','won','lost','prevented') THEN
    RAISE EXCEPTION 'invalid provider dispute' USING ERRCODE='check_violation';
  END IF;
  closed := p_state IN ('warning_closed','won','lost','prevented');
  PERFORM pg_advisory_xact_lock(hashtextextended('provider-payment:'||p_provider||':'||p_account||':'||p_payment_reference,0));
  SELECT * INTO ev FROM payment_provider_events
   WHERE provider=p_provider AND provider_account=p_account AND external_event_id=p_event_id;
  IF FOUND THEN
    IF ev.payload_digest IS DISTINCT FROM p_payload_digest THEN
      RAISE EXCEPTION 'provider event conflict' USING ERRCODE='unique_violation';
    END IF;
    SELECT * INTO d FROM payment_disputes x
     WHERE x.provider=p_provider AND x.provider_account=p_account AND x.external_id=p_dispute_reference;
    RETURN QUERY SELECT d.id,d.state,true;
    RETURN;
  END IF;
  SELECT * INTO pay FROM payments p
   WHERE p.provider=p_provider AND p.provider_account=p_account
     AND p.external_id=p_payment_reference AND p.state='settled'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'provider dispute payment not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=pay.currency;
  v_amount := p_amount_minor::numeric / (10::numeric ^ coalesce(minor,2));
  IF minor IS NULL OR upper(p_currency) IS DISTINCT FROM pay.currency OR v_amount>pay.amount THEN
    RAISE EXCEPTION 'provider dispute terms mismatch' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO d FROM payment_disputes x
   WHERE x.provider=p_provider AND x.provider_account=p_account AND x.external_id=p_dispute_reference
   FOR UPDATE;
  IF FOUND THEN
    IF d.payment_id IS DISTINCT FROM pay.id THEN
      RAISE EXCEPTION 'provider dispute conflict' USING ERRCODE='unique_violation';
    END IF;
    UPDATE payment_disputes x
       SET amount=v_amount, reason=p_reason, state=p_state,
           evidence_due_by=p_evidence_due_by,
           closed_at=CASE WHEN closed THEN coalesce(x.closed_at,now()) ELSE NULL END,
           updated_at=now()
     WHERE x.id=d.id
     RETURNING * INTO d;
  ELSE
    INSERT INTO payment_disputes(id,payment_id,provider,provider_account,external_id,amount,currency,
      reason,state,evidence_due_by,opened_at,closed_at)
    VALUES(p_dispute,pay.id,p_provider,p_account,p_dispute_reference,v_amount,pay.currency,
      p_reason,p_state,p_evidence_due_by,now(),CASE WHEN closed THEN now() END)
    RETURNING * INTO d;
  END IF;
  INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,
    verified_at,event_kind,payload_digest,state)
  VALUES(p_event,p_provider,p_account,p_event_id,pay.id,now(),'dispute.'||p_state,p_payload_digest,'applied');
  RETURN QUERY SELECT d.id,d.state,false;
END $$;

-- Finance readback: disputes against the organization's own online sales.
CREATE FUNCTION becomuna_auth.organization_purchase_disputes(p_organization uuid,p_limit integer)
RETURNS TABLE(dispute_id uuid,order_id uuid,payment_id uuid,payment_reference text,
 amount numeric,currency text,reason text,state text,evidence_due_by timestamptz,
 opened_at timestamptz,closed_at timestamptz,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,po.id,p.id,p.external_id,d.amount,d.currency,d.reason,d.state,d.evidence_due_by,
  d.opened_at,d.closed_at,d.updated_at
 FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id
 JOIN financial_obligations o ON o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=po.buyer_person_id
 JOIN invoice_lines l ON l.obligation_id=o.id
 JOIN payments p ON p.invoice_id=l.invoice_id
 JOIN payment_disputes d ON d.payment_id=p.id
 WHERE po.seller_organization_id=p_organization AND po.buyer_person_id IS NOT NULL
   AND (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
     OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance'))
 ORDER BY (d.closed_at IS NULL) DESC, d.evidence_due_by NULLS LAST, d.opened_at DESC, d.id
 LIMIT least(greatest(coalesce(p_limit,50),1),200)
$$;

REVOKE ALL ON FUNCTION becomuna_auth.record_provider_dispute(text,text,text,text,text,text,bigint,text,text,text,timestamptz,uuid,uuid),
  becomuna_auth.organization_purchase_disputes(uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_provider_dispute(text,text,text,text,text,text,bigint,text,text,text,timestamptz,uuid,uuid)
  FROM becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.record_provider_dispute(text,text,text,text,text,text,bigint,text,text,text,timestamptz,uuid,uuid)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_purchase_disputes(uuid,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_provider_dispute(text,text,text,text,text,text,bigint,text,text,text,timestamptz,uuid,uuid)
  TO becomuna_payment_worker;
