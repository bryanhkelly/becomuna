-- Unallocated forward candidate for curriculum order recovery (issue #134).
-- Install only in a disposable rehearsal until WS-00 allocates and registers it.
-- No table grants. The current buyer or distributor organization must hold finance
-- authority. Original supplier identity alone does not authorize buyer orders.
-- Financial readiness is not fulfillment authorization. A historical invoice
-- balance after refund is not necessarily a payable amount.
CREATE FUNCTION becomuna_auth.read_curriculum_purchases(
 p_session uuid,p_digest text,p_organization uuid,p_order uuid,p_limit integer,p_after uuid
) RETURNS TABLE(
 order_id uuid,
 created_at timestamptz,
 buyer_organization_id uuid,
 seller_organization_id uuid,
 order_state text,
 line_id uuid,
 line_state text,
 course_version_id uuid,
 listing_id uuid,
 title text,
 supplier_id uuid,
 offering_version_id uuid,
 price_id uuid,
 currency text,
 unit_amount numeric,
 listing_withdrawn_at timestamptz,
 obligation_id uuid,
 obligation_state text,
 invoice_id uuid,
 invoice_line_id uuid,
 invoice_state text,
 invoice_line_state text,
 gross_allocated numeric,
 refunded numeric,
 net_allocated numeric,
 invoice_outstanding numeric,
 fulfillment_id uuid,
 fulfillment_state text,
 license_id uuid,
 license_status text,
 valid_from timestamptz,
 valid_to timestamptz,
 license_effective boolean,
 payment_ready boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE item record;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_organization AND o.status='active')
   OR NOT (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
     OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')) THEN
  RAISE EXCEPTION 'curriculum purchases not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101
   OR (p_order IS NOT NULL AND (p_after IS NOT NULL OR p_limit<>1)) THEN
  RAISE EXCEPTION 'invalid curriculum purchase page' USING ERRCODE='check_violation';
 END IF;
 FOR item IN
  WITH page AS MATERIALIZED (
   SELECT po.*
   FROM public.purchase_orders po
   WHERE p_organization::uuid IN (po.buyer_organization_id,po.seller_organization_id)
     AND (p_order::uuid IS NULL OR po.id=p_order::uuid)
     AND (p_after::uuid IS NULL OR po.id>p_after::uuid)
     AND EXISTS (SELECT 1 FROM public.purchase_order_lines x
       WHERE x.order_id=po.id AND (x.curriculum_course_version_id IS NOT NULL
         OR x.curriculum_distribution_agreement_id IS NOT NULL))
   ORDER BY po.id LIMIT p_limit::integer
  ), facts AS (
   SELECT po.id AS order_id,po.created_at,po.buyer_organization_id,
    po.seller_organization_id,po.state AS order_state,pl.id AS line_id,
    pl.state AS line_state,pl.curriculum_course_version_id AS course_version_id,
    pl.curriculum_distribution_agreement_id AS listing_id,cv.title,
    c.publisher_id AS supplier_id,pl.offering_version_id,pl.price_id,
    pl.currency,pl.unit_amount,da.curriculum_listing_withdrawn_at AS listing_withdrawn_at,
    fo.id AS obligation_id,fo.state AS obligation_state,
    inv.id AS invoice_id,il.id AS invoice_line_id,inv.state AS invoice_state,
    il.invoice_state AS invoice_line_state,
    CASE WHEN il.id IS NOT NULL THEN a.gross END AS gross_allocated,
    CASE WHEN il.id IS NOT NULL THEN a.refunded END AS refunded,
    b.allocated AS net_allocated,b.outstanding AS invoice_outstanding,
    pf.id AS fulfillment_id,pf.state AS fulfillment_state,
    cl.id AS license_id,cl.status AS license_status,cl.valid_from,cl.valid_to,
    COALESCE(becomuna_auth.curriculum_marketplace_license_valid(
      cl.id,pl.curriculum_course_version_id,po.buyer_organization_id),false) AS license_effective,
    becomuna_auth.curriculum_purchase_payment_ready(po.id,pl.id) AS payment_ready,
    (po.buyer_person_id IS NULL AND po.buyer_organization_id IS NOT NULL
     AND lc.n=1 AND pl.id IS NOT NULL AND pl.quantity=1
     AND pl.beneficiary_person_id IS NULL AND pl.requested_deployment_id IS NULL
     AND pl.beneficiary_organization_id=po.buyer_organization_id
     AND pl.currency=po.currency AND pl.unit_amount>=0
     AND cv.id IS NOT NULL AND c.id IS NOT NULL AND da.id IS NOT NULL
     AND da.distributor_id=po.seller_organization_id
     AND da.offering_version_id=pl.offering_version_id
     AND da.curriculum_accepted_at<=po.created_at AND da.curriculum_accepted_by IS NOT NULL
     AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1',
       'supplierId',c.publisher_id,'courseVersionId',cv.id,
       'offeringVersionId',pl.offering_version_id,'distributorId',po.seller_organization_id,
       'priceId',pl.price_id,'unitAmount',pl.unit_amount,'currency',po.currency)
     AND (oc.n=0 OR (oc.n=1 AND fo.issuer_id=po.seller_organization_id
        AND fo.payer_organization_id=po.buyer_organization_id AND fo.payer_person_id IS NULL
        AND fo.amount=pl.unit_amount AND fo.currency=po.currency
        AND ilc.n=1 AND inv.id IS NOT NULL AND il.price_id=pl.price_id
        AND il.amount=pl.unit_amount AND il.currency=po.currency
        AND il.issuer_id=po.seller_organization_id AND inv.issuer_id=po.seller_organization_id
        AND inv.payer_id=po.buyer_organization_id AND inv.payer_person_id IS NULL
        AND inv.currency=po.currency AND il.payer_key=fo.payer_key AND inv.payer_key=fo.payer_key
        AND (SELECT count(*) FROM public.invoice_lines x WHERE x.invoice_id=inv.id)=1
        AND a.valid AND a.gross>=a.refunded AND b.allocated=a.gross-a.refunded
        AND b.allocated BETWEEN 0 AND pl.unit_amount))
     AND (fc.n=0 OR (fc.n=1 AND cl.id IS NOT NULL AND pf.quantity=1
        AND pf.entitlement_id IS NULL AND pf.subscription_id IS NULL
        AND cl.course_version_id=cv.id AND cl.licensee_id=po.buyer_organization_id
        AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1',
          'usage','organization_instruction','orderLineId',pl.id,
          'distributionAgreementId',da.id,'acceptedTerms',da.terms)))
     AND ((pl.state='fulfilled' AND po.state='completed' AND fc.n=1 AND pf.state='active')
        OR (pl.state='refunded' AND po.state='completed' AND fc.n=1 AND pf.state='refunded' AND cl.status='revoked')
        OR (pl.state IN ('open','cancelled') AND fc.n=0 AND po.state<>'completed'))
     AND (po.state<>'accepted' OR pl.unit_amount=0 OR oc.n=1)
     AND (pl.unit_amount=0 OR fc.n=0 OR oc.n=1)) IS TRUE AS integrity_ok
   FROM page po
   CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.purchase_order_lines x WHERE x.order_id=po.id) lc
   LEFT JOIN public.purchase_order_lines pl ON pl.order_id=po.id AND lc.n=1
   LEFT JOIN public.course_versions cv ON cv.id=pl.curriculum_course_version_id
   LEFT JOIN public.courses c ON c.id=cv.course_id
   LEFT JOIN public.distribution_agreements da ON da.id=pl.curriculum_distribution_agreement_id
   CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.financial_obligations x
     WHERE x.issuer_id=po.seller_organization_id AND x.reference='purchase-line:'||pl.id::text) oc
   LEFT JOIN public.financial_obligations fo ON fo.issuer_id=po.seller_organization_id
    AND fo.reference='purchase-line:'||pl.id::text AND oc.n=1
   CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.invoice_lines x WHERE x.obligation_id=fo.id) ilc
   LEFT JOIN public.invoice_lines il ON il.obligation_id=fo.id AND ilc.n=1
   LEFT JOIN public.invoices inv ON inv.id=il.invoice_id
   LEFT JOIN LATERAL public.invoice_line_balance(il.id) b ON il.id IS NOT NULL
   CROSS JOIN LATERAL (
    SELECT coalesce(sum(x.amount) FILTER (WHERE x.refund_id IS NULL),0) AS gross,
     coalesce(sum(x.amount) FILTER (WHERE x.refund_id IS NOT NULL),0) AS refunded,
     coalesce(bool_and((x.invoice_id=inv.id AND x.currency=po.currency
        AND x.amount>0 AND pay.invoice_id=inv.id AND pay.currency=po.currency
        AND pay.state='settled' AND pay.settled_at IS NOT NULL
        AND EXISTS(SELECT 1 FROM public.payment_provider_events e
          WHERE e.payment_id=pay.id AND e.provider=pay.provider
            AND e.provider_account=pay.provider_account AND e.state='applied'
            AND e.verified_at IS NOT NULL AND e.event_kind='payment.settled')
        AND (x.refund_id IS NULL OR (rf.payment_id=pay.id AND rf.state='settled'
          AND EXISTS(SELECT 1 FROM public.payment_provider_events e
            WHERE e.refund_id=rf.id AND e.provider=pay.provider
              AND e.provider_account=pay.provider_account AND e.state='applied'
              AND e.verified_at IS NOT NULL AND e.event_kind='refund.settled')))) IS TRUE),true) AS valid
    FROM public.payment_line_allocations x
    LEFT JOIN public.payments pay ON pay.id=x.payment_id
    LEFT JOIN public.refunds rf ON rf.id=x.refund_id
    WHERE x.invoice_line_id=il.id
   ) a
   CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.purchase_fulfillments x WHERE x.line_id=pl.id) fc
   LEFT JOIN public.purchase_fulfillments pf ON pf.line_id=pl.id AND fc.n=1
   LEFT JOIN public.content_licenses cl ON cl.id=pf.content_license_id
  )
  SELECT * FROM facts ORDER BY order_id
 LOOP
  IF item.integrity_ok IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'curriculum purchase requires reconciliation' USING ERRCODE='check_violation';
  END IF;
  order_id:=item.order_id;
  created_at:=item.created_at;
  buyer_organization_id:=item.buyer_organization_id;
  seller_organization_id:=item.seller_organization_id;
  order_state:=item.order_state;
  line_id:=item.line_id;
  line_state:=item.line_state;
  course_version_id:=item.course_version_id;
  listing_id:=item.listing_id;
  title:=item.title;
  supplier_id:=item.supplier_id;
  offering_version_id:=item.offering_version_id;
  price_id:=item.price_id;
  currency:=item.currency;
  unit_amount:=item.unit_amount;
  listing_withdrawn_at:=item.listing_withdrawn_at;
  obligation_id:=item.obligation_id;
  obligation_state:=item.obligation_state;
  invoice_id:=item.invoice_id;
  invoice_line_id:=item.invoice_line_id;
  invoice_state:=item.invoice_state;
  invoice_line_state:=item.invoice_line_state;
  gross_allocated:=item.gross_allocated;
  refunded:=item.refunded;
  net_allocated:=item.net_allocated;
  invoice_outstanding:=item.invoice_outstanding;
  fulfillment_id:=item.fulfillment_id;
  fulfillment_state:=item.fulfillment_state;
  license_id:=item.license_id;
  license_status:=item.license_status;
  valid_from:=item.valid_from;
  valid_to:=item.valid_to;
  license_effective:=item.license_effective;
  payment_ready:=item.payment_ready;
  RETURN NEXT;
 END LOOP;
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC,becomuna_app;
DO $acl$ BEGIN
 IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
  REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid) FROM becomuna_api_runtime;
 END IF;
END $acl$;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
