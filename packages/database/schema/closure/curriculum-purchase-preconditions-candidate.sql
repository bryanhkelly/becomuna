-- Organization-specific commands inferred from a record must also respect
-- the selected workspace. Direct owner-only candidate tests may omit selection.
CREATE FUNCTION becomuna_auth.require_curriculum_record_workspace(p_organization uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE selected text:=nullif(current_setting('becomuna.workspace_organization_id',true),'');
BEGIN
 IF selected IS NOT NULL AND (selected IS DISTINCT FROM p_organization::text
   OR current_setting('becomuna.workspace_organization_wide',true) IS DISTINCT FROM 'true') THEN
  RAISE EXCEPTION 'record outside organization workspace' USING ERRCODE='insufficient_privilege';
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_record_workspace(uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

-- Unallocated candidate for issue #134 / AR-13, based on main 9f6c4668.
-- Internal preconditions for a one-course, one-organization B2B digital purchase.
-- No public grant, API registration, issuance or payment mutation. These helpers
-- must run inside the eventual authorized fulfillment transaction, under its locks.
-- A distribution agreement's structural validity is NOT proof of accepted terms:
-- caller must validate supplier authorization, immutable commercial/rights snapshot,
-- scope, review, access grants and lifecycle before fulfillment. No default terms.

CREATE FUNCTION becomuna_auth.curriculum_distribution_mandate(
  p_agreement uuid, p_offering_version uuid, p_course_version uuid,
  p_distributor uuid
) RETURNS TABLE(supplier_id uuid, distributor_id uuid, terms jsonb, valid_to timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.publisher_id, da.distributor_id, da.terms, da.valid_to
  FROM distribution_agreements da
  JOIN offering_versions ov ON ov.id=da.offering_version_id
  JOIN offerings o ON o.id=ov.offering_id
  JOIN programs p ON p.id=o.program_id
  JOIN program_versions pv ON pv.id=ov.program_version_id AND pv.program_id=p.id
  JOIN offering_courses oc ON oc.offering_version_id=ov.id
  JOIN course_versions cv ON cv.id=oc.course_version_id
  JOIN courses c ON c.id=cv.course_id AND c.publisher_id=p.publisher_id
  JOIN organizations supplier ON supplier.id=c.publisher_id AND supplier.status='active'
  JOIN organizations distributor ON distributor.id=da.distributor_id AND distributor.status='active'
  WHERE da.id=p_agreement AND da.offering_version_id=p_offering_version
    AND da.distributor_id=p_distributor AND cv.id=p_course_version
    AND da.state='active' AND da.valid_from<=now()
    AND (da.valid_to IS NULL OR da.valid_to>now())
    AND ov.state='published' AND pv.state='published' AND cv.state='published'
    AND p.status='active'
    -- This initial slice does not infer rights to a third-party course or a bundle.
    AND (SELECT count(*) FROM offering_courses x WHERE x.offering_version_id=ov.id)=1
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests m ON m.id=w.manifest_id
      WHERE m.course_version_id=cv.id AND w.effective_at<=now()
    )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_distribution_mandate(uuid,uuid,uuid,uuid)
  FROM PUBLIC, becomuna_app;

-- Qualifying settlement for the exact order line, not merely an invoice with
-- the same amount. Return false for missing/ambiguous evidence or pending refunds.
-- Zero price requires no provider event; all other checks remain mandatory.
-- The final command must lock/recheck the order, line, invoice, payments and
-- agreement against concurrent withdrawal/refund and bind fulfillment identity.
CREATE FUNCTION becomuna_auth.curriculum_purchase_payment_ready(p_order uuid,p_line uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM purchase_orders po
    JOIN purchase_order_lines pl ON pl.order_id=po.id AND pl.id=p_line
    JOIN organizations buyer ON buyer.id=po.buyer_organization_id AND buyer.status='active'
    JOIN organizations seller ON seller.id=po.seller_organization_id AND seller.status='active'
    JOIN prices pr ON pr.id=pl.price_id AND pr.offering_version_id=pl.offering_version_id
      AND pr.currency=pl.currency
    WHERE po.id=p_order AND po.buyer_person_id IS NULL
      AND pl.beneficiary_organization_id=po.buyer_organization_id
      AND pl.beneficiary_person_id IS NULL AND pl.requested_deployment_id IS NULL
      AND pl.quantity=1 AND pl.currency=po.currency AND pl.state='open'
      AND (SELECT count(*) FROM purchase_order_lines x WHERE x.order_id=po.id)=1
      AND NOT EXISTS (SELECT 1 FROM purchase_fulfillments f WHERE f.line_id=pl.id)
      AND (
        (pl.unit_amount=0 AND po.state IN ('submitted','accepted'))
        OR (
          pl.unit_amount>0 AND po.state='accepted'
          AND EXISTS (
            SELECT 1 FROM financial_obligations fo
            JOIN invoice_lines il ON il.obligation_id=fo.id
            JOIN invoices inv ON inv.id=il.invoice_id
            CROSS JOIN LATERAL invoice_line_balance(il.id) balance
            WHERE fo.reference='purchase-line:'||pl.id::text
              AND fo.issuer_id=po.seller_organization_id
              AND fo.payer_organization_id=po.buyer_organization_id
              AND fo.state='open' AND fo.amount=pl.unit_amount
              AND fo.currency=po.currency
              AND inv.issuer_id=po.seller_organization_id
              AND inv.payer_id=po.buyer_organization_id
              AND inv.state='issued' AND il.invoice_state='issued'
              AND inv.currency=po.currency AND il.currency=po.currency
              AND il.price_id=pl.price_id AND il.amount=pl.unit_amount
              AND balance.allocated=pl.unit_amount AND balance.outstanding=0
              AND (SELECT count(*) FROM invoice_lines x WHERE x.obligation_id=fo.id)=1
              AND EXISTS (
                SELECT 1 FROM payment_line_allocations a WHERE a.invoice_line_id=il.id
                  AND a.refund_id IS NULL
              )
              AND NOT EXISTS (
                SELECT 1 FROM payment_line_allocations a
                JOIN payments pay ON pay.id=a.payment_id
                WHERE a.invoice_line_id=il.id AND (
                  a.refund_id IS NOT NULL OR pay.state<>'settled' OR pay.settled_at IS NULL
                  OR NOT EXISTS (
                    SELECT 1 FROM payment_provider_events e
                    WHERE e.payment_id=pay.id AND e.provider=pay.provider
                      AND e.provider_account=pay.provider_account AND e.state='applied'
                  )
                  OR EXISTS (
                    SELECT 1 FROM refunds f WHERE f.payment_id=pay.id
                      AND f.state IN ('pending','settled')
                  )
                )
              )
          )
        )
      )
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_purchase_payment_ready(uuid,uuid)
  FROM PUBLIC, becomuna_app;
-- No grant to becomuna_api_runtime or becomuna_app. Only the owning command
-- may consume these private checks; no standalone endpoint or caller-supplied receipt.
