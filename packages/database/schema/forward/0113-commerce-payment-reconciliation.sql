-- Commerce payment reconciliation (WS-COMMERCE). The payment worker compares
-- provider payments with the ledger and reports money and access that need a
-- person. Read-only: missed payments are recorded through
-- record_provider_payment after a provider readback, never here.

-- Which of these provider payment references are already recorded.
CREATE FUNCTION becomuna_auth.provider_recorded_payments(
  p_provider text, p_account text, p_references text[]
) RETURNS TABLE(payment_reference text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p.external_id FROM payments p
 WHERE p.provider=p_provider AND p.provider_account=p_account
   AND p.external_id=ANY(p_references[1:500])
$$;

-- Reconciliation signals for one provider account. Each row is a condition
-- that needs a person; zero rows mean nothing to do.
CREATE FUNCTION becomuna_auth.provider_payment_health(p_provider text, p_account text)
RETURNS TABLE(signal text, item_count bigint, oldest_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH scoped AS (
   SELECT p.* FROM payments p
   WHERE p.provider=p_provider AND p.provider_account=p_account AND p.state='settled'
 ), signals AS (
   -- Settled money that was never applied to an invoice line (overpayment,
   -- cancelled order or refund in flight at settlement): finance must refund.
   SELECT 'unallocated_payment'::text AS signal, s.settled_at AS at FROM scoped s
   WHERE s.settled_at < now() - interval '1 hour'
     AND NOT EXISTS(SELECT 1 FROM payment_line_allocations x WHERE x.payment_id=s.id AND x.refund_id IS NULL)
     AND s.amount > COALESCE((SELECT sum(r.amount) FROM refunds r WHERE r.payment_id=s.id AND r.state='settled'),0)
   UNION ALL
   -- Paid and allocated, but the buyer still has no access.
   SELECT 'unfulfilled_purchase', s.settled_at FROM scoped s
   JOIN payment_line_allocations x ON x.payment_id=s.id AND x.refund_id IS NULL
   JOIN invoice_lines l ON l.id=x.invoice_line_id
   JOIN financial_obligations o ON o.id=l.obligation_id AND o.reference LIKE 'purchase-line:%'
   JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text AND pl.state='open'
   JOIN purchase_orders po ON po.id=pl.order_id AND po.state='accepted'
   WHERE s.settled_at < now() - interval '15 minutes'
     AND NOT EXISTS(SELECT 1 FROM purchase_fulfillments f WHERE f.line_id=pl.id)
   UNION ALL
   -- A refund the provider has not confirmed after two days.
   SELECT 'pending_refund', r.occurred_at FROM refunds r JOIN scoped s ON s.id=r.payment_id
   WHERE r.state='pending' AND r.occurred_at < now() - interval '48 hours'
   UNION ALL
   -- A settled refund that finance has not reconciled to the invoice.
   SELECT 'unreconciled_refund', r.occurred_at FROM refunds r JOIN scoped s ON s.id=r.payment_id
   WHERE r.state='settled' AND r.occurred_at < now() - interval '24 hours'
     AND NOT EXISTS(SELECT 1 FROM payment_line_allocations x WHERE x.refund_id=r.id)
   UNION ALL
   -- Disputes waiting for evidence.
   SELECT 'dispute_needs_response', coalesce(d.evidence_due_by,d.opened_at) FROM payment_disputes d
   WHERE d.provider=p_provider AND d.provider_account=p_account
     AND d.state IN ('needs_response','warning_needs_response')
 )
 SELECT signal, count(*), min(at) FROM signals GROUP BY signal ORDER BY signal
$$;

REVOKE ALL ON FUNCTION becomuna_auth.provider_recorded_payments(text,text,text[]),
  becomuna_auth.provider_payment_health(text,text) FROM PUBLIC, becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.provider_recorded_payments(text,text,text[]),
      becomuna_auth.provider_payment_health(text,text) FROM becomuna_api_runtime;
  END IF;
END $acl$;
GRANT EXECUTE ON FUNCTION becomuna_auth.provider_recorded_payments(text,text,text[]),
  becomuna_auth.provider_payment_health(text,text) TO becomuna_payment_worker;
