-- Canonical curriculum marketplace: distribution, pricing, purchase, licensing and institutional delivery.

DO $structure$
DECLARE present integer;
BEGIN
  SELECT count(*) INTO present FROM pg_attribute
  WHERE attrelid='public.distribution_agreements'::regclass AND NOT attisdropped
    AND attname IN ('curriculum_proposed_by', 'curriculum_accepted_by', 'curriculum_accepted_at', 'curriculum_listing_withdrawn_at', 'curriculum_listing_withdrawn_by');
  IF present=0 THEN
    ALTER TABLE public.distribution_agreements ADD COLUMN "curriculum_proposed_by" uuid REFERENCES public."persons"("id");
    ALTER TABLE public.distribution_agreements ADD COLUMN "curriculum_accepted_by" uuid REFERENCES public."persons"("id");
    ALTER TABLE public.distribution_agreements ADD COLUMN "curriculum_accepted_at" timestamptz;
    ALTER TABLE public.distribution_agreements ADD COLUMN "curriculum_listing_withdrawn_at" timestamptz;
    ALTER TABLE public.distribution_agreements ADD COLUMN "curriculum_listing_withdrawn_by" uuid REFERENCES public."persons"("id");
    ALTER TABLE public.distribution_agreements ADD CONSTRAINT "curriculum_agreement_acceptance_complete" CHECK ((curriculum_accepted_by IS NULL) = (curriculum_accepted_at IS NULL)
    AND (curriculum_accepted_by IS NULL OR curriculum_proposed_by IS NOT NULL)
    AND (curriculum_proposed_by IS NULL OR
      ((state='draft' AND curriculum_accepted_by IS NULL)
       OR (state='active' AND curriculum_accepted_by IS NOT NULL)
       OR state IN ('expired','terminated')))
    AND (curriculum_accepted_at IS NULL OR curriculum_accepted_at>=created_at));
    ALTER TABLE public.distribution_agreements ADD CONSTRAINT "curriculum_listing_withdrawal_complete" CHECK ((curriculum_listing_withdrawn_at IS NULL) = (curriculum_listing_withdrawn_by IS NULL)
    AND (curriculum_listing_withdrawn_at IS NULL OR
      (curriculum_proposed_by IS NOT NULL AND curriculum_accepted_at IS NOT NULL
       AND curriculum_listing_withdrawn_at>=curriculum_accepted_at)));
  ELSIF present<>5 THEN
    RAISE EXCEPTION 'partial curriculum model: distribution_agreements';
  END IF;
END $structure$;
DO $structure$
DECLARE present integer;
BEGIN
  SELECT count(*) INTO present FROM pg_attribute
  WHERE attrelid='public.purchase_order_lines'::regclass AND NOT attisdropped
    AND attname IN ('curriculum_course_version_id', 'curriculum_distribution_agreement_id');
  IF present=0 THEN
    ALTER TABLE public.purchase_order_lines ADD COLUMN "curriculum_course_version_id" uuid REFERENCES public."course_versions"("id");
    ALTER TABLE public.purchase_order_lines ADD COLUMN "curriculum_distribution_agreement_id" uuid REFERENCES public."distribution_agreements"("id");
    ALTER TABLE public.purchase_order_lines ADD CONSTRAINT "purchase_line_curriculum_pin_complete" CHECK (num_nonnulls(curriculum_course_version_id,curriculum_distribution_agreement_id) IN (0,2));
    ALTER TABLE public.purchase_order_lines ADD CONSTRAINT "purchase_line_curriculum_pin_scope" CHECK (curriculum_course_version_id IS NULL OR (
      requested_deployment_id IS NULL AND quantity=1
      AND beneficiary_organization_id IS NOT NULL AND beneficiary_person_id IS NULL
    ));
  ELSIF present<>2 THEN
    RAISE EXCEPTION 'partial curriculum model: purchase_order_lines';
  END IF;
END $structure$;
DO $structure$
DECLARE present integer;
BEGIN
  SELECT count(*) INTO present FROM pg_attribute
  WHERE attrelid='public.revenue_share_agreements'::regclass AND NOT attisdropped
    AND attname IN ('curriculum_proposed_by', 'curriculum_decided_by', 'curriculum_decided_at', 'curriculum_decision');
  IF present=0 THEN
    ALTER TABLE public.revenue_share_agreements ADD COLUMN "curriculum_proposed_by" uuid REFERENCES public."persons"("id");
    ALTER TABLE public.revenue_share_agreements ADD COLUMN "curriculum_decided_by" uuid REFERENCES public."persons"("id");
    ALTER TABLE public.revenue_share_agreements ADD COLUMN "curriculum_decided_at" timestamptz;
    ALTER TABLE public.revenue_share_agreements ADD COLUMN "curriculum_decision" text;
    ALTER TABLE public.revenue_share_agreements ADD CONSTRAINT "curriculum_revenue_share_decision_complete" CHECK ((curriculum_proposed_by IS NULL AND curriculum_decided_by IS NULL AND curriculum_decided_at IS NULL AND curriculum_decision IS NULL AND (terms->>'kind') IS DISTINCT FROM 'curriculum_revenue_share_v1') OR (curriculum_proposed_by IS NOT NULL AND (terms->>'kind') IS NOT DISTINCT FROM 'curriculum_revenue_share_v1' AND ((curriculum_decided_by IS NULL AND curriculum_decided_at IS NULL AND curriculum_decision IS NULL) OR (curriculum_decided_by IS NOT NULL AND curriculum_decided_at IS NOT NULL AND curriculum_decided_at >= created_at AND curriculum_decision IS NOT NULL AND curriculum_decision IN ('accepted','rejected','withdrawn')))));
  ELSIF present<>4 THEN
    RAISE EXCEPTION 'partial curriculum model: revenue_share_agreements';
  END IF;
END $structure$;

-- curriculum-license-replay-candidate.sql

-- Unallocated forward-only candidate: content-license replay binds the entire validity interval.
-- Base: 9f6c4668cb42675a1a21b1ba151da0729f8c72b9. See issue #134.
-- WS-00/commerce owner must reconcile current functions, allocate migration, compile schema,
-- and run restricted-role tests before integration. Do not apply to primary.
-- This bounded correction does not establish supplier delegation, order fulfillment,
-- or new license issuance authority. Those remain separate requirements.

CREATE OR REPLACE FUNCTION becomuna_auth.issue_content_license(
  p_session uuid, p_digest text, p_license uuid, p_course_version uuid,
  p_licensee uuid, p_valid_from timestamptz, p_valid_to timestamptz
) RETURNS TABLE(license_id uuid, status text, valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing content_licenses%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_finance_actor(p_session, p_digest, p_licensee);
  IF p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from THEN
    RAISE EXCEPTION 'license interval is invalid' USING ERRCODE = 'check_violation';
  END IF;
  -- Serialize commands for the same deterministic license identity before read/insert.
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/content-license/' || p_license::text,0));
  SELECT * INTO existing FROM content_licenses WHERE id = p_license;
  IF FOUND THEN
    IF existing.course_version_id IS DISTINCT FROM p_course_version
       OR existing.licensee_id IS DISTINCT FROM p_licensee
       OR existing.valid_from IS DISTINCT FROM p_valid_from
       OR existing.valid_to IS DISTINCT FROM p_valid_to THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.status, existing.valid_to;
    RETURN;
  END IF;
  INSERT INTO content_licenses(
    id, course_version_id, licensee_id, valid_from, valid_to, terms, status
  ) VALUES (
    p_license, p_course_version, p_licensee, p_valid_from, p_valid_to, '{}'::jsonb, 'active'
  );
  RETURN QUERY SELECT p_license, 'active'::text, p_valid_to;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_content_license(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_content_license(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) TO becomuna_app;


-- curriculum-purchase-preconditions-candidate.sql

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
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_record_workspace(uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_record_workspace(uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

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


-- curriculum-license-fulfillment-candidate.sql

-- Unallocated candidate for issue #134 / AR-13. Requires the preceding
-- curriculum-purchase-preconditions-candidate.sql. NOT a registered migration.
-- Proposed narrow contract: an order for one published course grants the buyer
-- organization instructional use under an explicitly accepted supplier mandate.
-- The model/terms vocabulary and authorized submission/acceptance writers require
-- WS-00/commerce owner approval. Do not infer rights from existing agreements.
-- No public or runtime EXECUTE grant; no production endpoint activation.

-- One immutable supplier-authorized product agreement, not a new organization
-- relationship for every SKU/price. Legacy deployment agreements remain unchanged.
CREATE FUNCTION becomuna_auth.guard_curriculum_purchase_pin() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF ROW(NEW.curriculum_course_version_id,NEW.curriculum_distribution_agreement_id) IS DISTINCT FROM
     ROW(OLD.curriculum_course_version_id,OLD.curriculum_distribution_agreement_id)
    OR (OLD.curriculum_course_version_id IS NOT NULL AND
      ROW(NEW.order_id,NEW.offering_version_id,NEW.price_id,NEW.quantity,
          NEW.unit_amount,NEW.currency,NEW.beneficiary_organization_id,
          NEW.beneficiary_person_id,NEW.requested_deployment_id) IS DISTINCT FROM
      ROW(OLD.order_id,OLD.offering_version_id,OLD.price_id,OLD.quantity,
          OLD.unit_amount,OLD.currency,OLD.beneficiary_organization_id,
          OLD.beneficiary_person_id,OLD.requested_deployment_id)) THEN
    RAISE EXCEPTION 'curriculum purchase pin is immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_curriculum_purchase_pin() FROM PUBLIC,becomuna_app;
CREATE TRIGGER purchase_line_curriculum_pin
  BEFORE UPDATE ON purchase_order_lines FOR EACH ROW
  EXECUTE FUNCTION becomuna_auth.guard_curriculum_purchase_pin();

-- A published course is not an accepted distribution agreement. The proposed
-- explicit terms are a minimal opt-in contract, not a migration of legacy JSON:
-- kind=curriculum_distribution_v1, offeringVersionId, courseVersionId,
-- supplierId, distributorId, usage=organization_instruction, licenseValidTo
-- (absolute timestamp or explicit null). The accepted agreement itself is the
-- immutable commercial terms version. No redistribution/modification rights.
-- Explicit supplier-owned asset distribution grant plus accepted course mandate.
-- No implicit third-party sublicensing; no generated buyer asset grants.
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_delegated_asset_right(p_agreement uuid,p_version uuid,p_asset uuid,p_usage text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
 SELECT p_usage='instruction' AND EXISTS (
   SELECT 1 FROM distribution_agreements da
   JOIN course_versions cv ON cv.id=p_version
   JOIN courses c ON c.id=cv.course_id
   JOIN assets a ON a.id=p_asset AND a.owner_id=c.publisher_id
   JOIN asset_rights_grants g ON g.asset_id=a.id AND g.grantee_id=da.distributor_id
   WHERE da.id=p_agreement AND da.curriculum_accepted_at IS NOT NULL
     AND da.curriculum_proposed_by IS NOT NULL AND da.curriculum_accepted_by IS NOT NULL
     AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1','usage','organization_instruction',
       'courseVersionId',cv.id,'supplierId',c.publisher_id,'distributorId',da.distributor_id)
     AND g.purpose='distribution' AND g.revoked_at IS NULL AND g.valid_from<=now()
     AND (g.valid_to IS NULL OR g.valid_to>now())
 )
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_delegated_asset_right(uuid,uuid,uuid,text) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_delegated_asset_right(uuid,uuid,uuid,text) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

CREATE FUNCTION becomuna_auth.fulfill_curriculum_purchase(
  p_session uuid,p_digest text,p_order uuid,p_line uuid,p_license uuid,
  p_fulfillment uuid,p_request uuid
) RETURNS TABLE(order_id uuid,line_id uuid,license_id uuid,fulfillment_id uuid,
                course_version_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
  prior purchase_fulfillments%ROWTYPE; issued content_licenses%ROWTYPE;
  da distribution_agreements%ROWTYPE; supplier uuid; until_at timestamptz;
  manifest uuid; terms jsonb; license_terms jsonb;
BEGIN
  SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND OR po.buyer_organization_id IS NULL OR po.buyer_person_id IS NOT NULL THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(po.seller_organization_id);
  a:=becomuna_auth.require_finance_actor(p_session,p_digest,po.seller_organization_id);
  IF NOT becomuna_auth.actor_has_organization_permission(po.seller_organization_id,'write_finance') THEN
    RAISE EXCEPTION 'fulfillment not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO pl FROM purchase_order_lines WHERE id=p_line AND order_id=po.id FOR UPDATE;
  IF NOT FOUND OR pl.curriculum_course_version_id IS NULL OR pl.quantity<>1
    OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
    OR pl.requested_deployment_id IS NOT NULL THEN
    RAISE EXCEPTION 'curriculum purchase pin required' USING ERRCODE='check_violation';
  END IF;

  -- Same-key replay is a receipt, not a new grant or extension of access.
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/curriculum-fulfillment/'||p_request::text,0));
  SELECT * INTO prior FROM purchase_fulfillments WHERE request_key=p_request;
  IF FOUND THEN
    IF prior.id IS DISTINCT FROM p_fulfillment OR prior.line_id IS DISTINCT FROM pl.id
      OR prior.content_license_id IS DISTINCT FROM p_license THEN
      RAISE EXCEPTION 'fulfillment payload conflict' USING ERRCODE='unique_violation';
    END IF;
    SELECT * INTO issued FROM content_licenses WHERE id=p_license;
    IF NOT FOUND OR issued.course_version_id IS DISTINCT FROM pl.curriculum_course_version_id
      OR issued.licensee_id IS DISTINCT FROM po.buyer_organization_id THEN
      RAISE EXCEPTION 'license lineage mismatch' USING ERRCODE='check_violation';
    END IF;
    RETURN QUERY SELECT po.id,pl.id,issued.id,prior.id,issued.course_version_id,issued.status;
    RETURN;
  END IF;

  -- Serialize withdrawal/revision checks with the owning course/version
  -- operations; lock the immutable accepted supplier mandate.
  PERFORM cv.id FROM course_versions cv WHERE cv.id=pl.curriculum_course_version_id FOR UPDATE;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=pl.offering_version_id FOR UPDATE;
  SELECT * INTO da FROM distribution_agreements
    WHERE id=pl.curriculum_distribution_agreement_id FOR UPDATE;
  SELECT m.supplier_id INTO supplier
    FROM becomuna_auth.curriculum_distribution_mandate(da.id,pl.offering_version_id,
      pl.curriculum_course_version_id,po.seller_organization_id) m;
  IF supplier IS NULL OR da.curriculum_proposed_by IS NULL
    OR da.curriculum_accepted_by IS NULL OR da.curriculum_accepted_at IS NULL
    OR da.curriculum_accepted_at>po.created_at OR da.valid_from>po.created_at THEN
    RAISE EXCEPTION 'accepted supplier mandate required' USING ERRCODE='check_violation';
  END IF;
  terms:=da.terms;
  IF jsonb_typeof(terms) IS DISTINCT FROM 'object' OR NOT terms @> jsonb_build_object(
      'kind','curriculum_distribution_v1','offeringVersionId',pl.offering_version_id,
      'courseVersionId',pl.curriculum_course_version_id,'supplierId',supplier,
      'distributorId',po.seller_organization_id,'usage','organization_instruction',
      'audience','all_active_organizations','priceId',pl.price_id,
      'unitAmount',pl.unit_amount,'currency',pl.currency)
    OR NOT (terms ? 'licenseValidTo')
    OR jsonb_typeof(terms->'licenseValidTo') NOT IN ('string','null') THEN
    RAISE EXCEPTION 'explicit instructional licensing terms required' USING ERRCODE='check_violation';
  END IF;
  until_at:=(terms->>'licenseValidTo')::timestamptz;
  IF (until_at IS NOT NULL AND until_at<=now())
    OR (da.valid_to IS NOT NULL AND (until_at IS NULL OR until_at>da.valid_to)) THEN
    RAISE EXCEPTION 'license exceeds accepted mandate' USING ERRCODE='check_violation';
  END IF;

  -- Reuse native approved release/asset rights; do not manufacture file grants.
  SELECT m.id INTO manifest FROM content_manifests m
    WHERE m.course_version_id=pl.curriculum_course_version_id AND m.published_at<=now()
    ORDER BY m.published_at DESC,m.id DESC LIMIT 1;
  IF manifest IS NULL OR (SELECT d.decision FROM publication_review_decisions d
      WHERE d.course_version_id=pl.curriculum_course_version_id
      ORDER BY d.decided_at DESC,d.id DESC LIMIT 1) IS DISTINCT FROM 'approved'
    OR EXISTS (
      SELECT 1 FROM content_manifest_items i
      JOIN assets asset ON asset.id=i.asset_id
      LEFT JOIN asset_rights_grants g ON g.id=i.rights_grant_id
      WHERE i.manifest_id=manifest AND (
        i.digest IS DISTINCT FROM asset.digest OR g.id IS NULL
        OR g.asset_id IS DISTINCT FROM i.asset_id OR g.purpose IS DISTINCT FROM i.usage_kind
        OR g.revoked_at IS NOT NULL OR g.valid_from>now()
        OR (g.valid_to IS NOT NULL AND g.valid_to<=now())
        OR (NOT becomuna_auth.curriculum_delegated_asset_right(da.id,pl.curriculum_course_version_id,i.asset_id,i.usage_kind)
          AND NOT EXISTS (SELECT 1 FROM asset_rights_grants bg
          WHERE bg.asset_id=i.asset_id AND bg.grantee_id=po.buyer_organization_id
            AND bg.purpose=i.usage_kind AND bg.revoked_at IS NULL AND bg.valid_from<=now()
            AND (bg.valid_to IS NULL OR bg.valid_to>now())))
      )
    ) OR EXISTS (
      SELECT 1 FROM course_units u JOIN lessons l ON l.unit_id=u.id
      JOIN activities act ON act.lesson_id=l.id JOIN activity_assets aa ON aa.activity_id=act.id
      WHERE u.course_version_id=pl.curriculum_course_version_id AND NOT EXISTS (
        SELECT 1 FROM content_manifest_items i WHERE i.manifest_id=manifest AND i.asset_id=aa.asset_id)
    ) THEN
    RAISE EXCEPTION 'approved curriculum rights required' USING ERRCODE='check_violation';
  END IF;

  -- Existing invoice/allocation/refund writers must share this lock ordering.
  PERFORM inv.id FROM invoices inv JOIN invoice_lines il ON il.invoice_id=inv.id
    JOIN financial_obligations fo ON fo.id=il.obligation_id
    WHERE fo.issuer_id=po.seller_organization_id AND fo.reference='purchase-line:'||pl.id::text
    ORDER BY inv.id FOR UPDATE OF inv;
  PERFORM il.id FROM invoice_lines il JOIN financial_obligations fo ON fo.id=il.obligation_id
    WHERE fo.issuer_id=po.seller_organization_id AND fo.reference='purchase-line:'||pl.id::text
    ORDER BY il.id FOR UPDATE OF il,fo;
  PERFORM pay.id FROM payments pay WHERE pay.invoice_id IN (
    SELECT il.invoice_id FROM invoice_lines il JOIN financial_obligations fo ON fo.id=il.obligation_id
    WHERE fo.issuer_id=po.seller_organization_id AND fo.reference='purchase-line:'||pl.id::text
  ) ORDER BY pay.id FOR UPDATE;
  IF NOT becomuna_auth.curriculum_purchase_payment_ready(po.id,pl.id) THEN
    RAISE EXCEPTION 'purchase not ready for fulfillment' USING ERRCODE='check_violation';
  END IF;

  -- Pin the accepted lineage and explicit use rights; seller cannot supply a
  -- different validity interval or substitute the original supplier.
  license_terms:=jsonb_build_object('kind','curriculum_distribution_v1',
    'usage','organization_instruction','supplierId',supplier,
    'distributorId',po.seller_organization_id,'offeringVersionId',pl.offering_version_id,
    'distributionAgreementId',da.id,'supplierProposedBy',da.curriculum_proposed_by,
    'distributorAcceptedBy',da.curriculum_accepted_by,'acceptedAt',da.curriculum_accepted_at,'orderLineId',pl.id,
    'acceptedTerms',terms);
  INSERT INTO content_licenses(id,course_version_id,licensee_id,valid_from,valid_to,terms,status)
    VALUES(p_license,pl.curriculum_course_version_id,po.buyer_organization_id,now(),until_at,license_terms,'active');
  INSERT INTO purchase_fulfillments(id,line_id,content_license_id,quantity,request_key,state)
    VALUES(p_fulfillment,pl.id,p_license,1,p_request,'active');
  UPDATE purchase_order_lines SET state='fulfilled' WHERE id=pl.id;
  UPDATE purchase_orders SET state='completed' WHERE id=po.id;
  RETURN QUERY SELECT po.id,pl.id,p_license,p_fulfillment,pl.curriculum_course_version_id,'active'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid)
  FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid)
      FROM becomuna_api_runtime;
  END IF;
END $runtime$;
-- Still blocked: accepted mandate writer/authorization and immutable revisions,
-- qualified product/price/terms pin creation, protected asset-grant issuance,
-- refund/reversal coordination, licensed adoption/read enforcement, real tests.
-- Do not grant EXECUTE until those paths and exact-revision acceptance pass.


-- curriculum-marketplace-order-candidate.sql

-- Unallocated candidate for #134 / AR-13. Apply after prior curriculum candidates.
-- Narrow, opt-in single-course institutional sale. No fabricated deployment.
-- Proposed terms vocabulary and logical model require coordinator approval.
-- Supplier explicitly proposes the price, instructional rights and audience;
-- distributor explicitly accepts. No implicit listing from private publication.
-- No application EXECUTE grants or API registration.


CREATE FUNCTION becomuna_auth.guard_curriculum_mandate() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.curriculum_proposed_by IS NOT NULL THEN
      RAISE EXCEPTION 'curriculum mandate history is immutable' USING ERRCODE='check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (ROW(NEW.curriculum_listing_withdrawn_at,NEW.curriculum_listing_withdrawn_by)
      IS DISTINCT FROM ROW(OLD.curriculum_listing_withdrawn_at,OLD.curriculum_listing_withdrawn_by)
      AND NOT (OLD.curriculum_listing_withdrawn_at IS NULL AND OLD.state='active'
        AND OLD.curriculum_accepted_at IS NOT NULL AND NEW.curriculum_listing_withdrawn_at IS NOT NULL
        AND NEW.curriculum_listing_withdrawn_by IS NOT NULL))
    OR NEW.curriculum_proposed_by IS DISTINCT FROM OLD.curriculum_proposed_by
    OR (OLD.curriculum_proposed_by IS NOT NULL AND
      ROW(NEW.id,NEW.created_at,NEW.offering_version_id,NEW.distributor_id,NEW.valid_from,NEW.valid_to,NEW.terms)
      IS DISTINCT FROM
      ROW(OLD.id,OLD.created_at,OLD.offering_version_id,OLD.distributor_id,OLD.valid_from,OLD.valid_to,OLD.terms))
    OR (OLD.curriculum_proposed_by IS NOT NULL AND OLD.state<>NEW.state
      AND NOT ((OLD.state='draft' AND NEW.state IN ('active','terminated','expired'))
        OR (OLD.state='active' AND NEW.state IN ('terminated','expired'))))
    OR (ROW(NEW.curriculum_accepted_by,NEW.curriculum_accepted_at) IS DISTINCT FROM
        ROW(OLD.curriculum_accepted_by,OLD.curriculum_accepted_at)
      AND NOT (OLD.curriculum_proposed_by IS NOT NULL AND OLD.state='draft'
        AND NEW.state='active' AND OLD.curriculum_accepted_by IS NULL
        AND NEW.curriculum_accepted_by IS NOT NULL AND NEW.curriculum_accepted_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'curriculum mandate is immutable; propose a new agreement'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER curriculum_distribution_mandate_history
  BEFORE UPDATE OR DELETE ON distribution_agreements FOR EACH ROW
  EXECUTE FUNCTION becomuna_auth.guard_curriculum_mandate();

-- Private catalog validation, deliberately excludes ordinary learner offerings
-- unless their publisher explicitly opts into this B2B mandate.
CREATE FUNCTION becomuna_auth.curriculum_wholesale_product(
  p_course_version uuid,p_offering_version uuid,p_price uuid,p_supplier uuid
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM course_versions cv JOIN courses c ON c.id=cv.course_id
    JOIN offering_courses oc ON oc.course_version_id=cv.id
    JOIN offering_versions ov ON ov.id=oc.offering_version_id
    JOIN offerings o ON o.id=ov.offering_id
    JOIN programs p ON p.id=o.program_id
    JOIN program_versions pv ON pv.id=ov.program_version_id AND pv.program_id=p.id
    JOIN prices pr ON pr.offering_version_id=ov.id
    JOIN organizations supplier ON supplier.id=c.publisher_id AND supplier.status='active'
    WHERE cv.id=p_course_version AND ov.id=p_offering_version AND pr.id=p_price
      AND c.publisher_id=p_supplier AND p.publisher_id=p_supplier
      AND cv.state='published' AND ov.state='published' AND pv.state='published'
      AND o.status='available' AND p.status='active'
      AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())
      AND (SELECT count(*) FROM offering_courses x WHERE x.offering_version_id=ov.id)=1
      AND NOT EXISTS(SELECT 1 FROM deployments d WHERE d.offering_version_id=ov.id)
      AND EXISTS (SELECT 1 FROM content_manifests m WHERE m.course_version_id=cv.id AND m.published_at<=now())
      AND (SELECT r.decision FROM publication_review_decisions r WHERE r.course_version_id=cv.id
        ORDER BY r.decided_at DESC,r.id DESC LIMIT 1)='approved'
      AND NOT EXISTS (SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
        WHERE m.course_version_id=cv.id AND w.effective_at<=now())
  )
$$;

-- Explicit revenue-share revision; one existing supplier/distributor relationship.
CREATE FUNCTION becomuna_auth.curriculum_revenue_share_rate(p_agreement uuid,p_supplier uuid,p_distributor uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT CASE WHEN jsonb_typeof(r.terms->'supplierShareBps')='number'
    AND (r.terms->>'supplierShareBps') ~ '^[0-9]{1,5}$'
    THEN CASE WHEN (r.terms->>'supplierShareBps')::integer BETWEEN 0 AND 10000
              THEN (r.terms->>'supplierShareBps')::integer END END
 FROM revenue_share_agreements r JOIN relationships rel ON rel.id=r.relationship_id
 JOIN entity_refs src ON src.id=rel.source_id AND src.kind='organization'
 JOIN entity_refs dst ON dst.id=rel.target_id AND dst.kind='organization'
 WHERE r.id=p_agreement AND src.organization_id=p_supplier AND dst.organization_id=p_distributor
   AND rel.state='accepted' AND rel.valid_from<=clock_timestamp() AND (rel.valid_to IS NULL OR rel.valid_to>clock_timestamp())
   AND r.curriculum_proposed_by IS NOT NULL AND r.curriculum_decision='accepted' AND r.curriculum_decided_at<=clock_timestamp()
   AND r.valid_from<=clock_timestamp() AND (r.valid_to IS NULL OR r.valid_to>clock_timestamp())
   AND r.terms @> jsonb_build_object('kind','curriculum_revenue_share_v1','basis','net_allocated_payment')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_revenue_share_rate(uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_revenue_share_rate(uuid,uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

CREATE FUNCTION becomuna_auth.propose_curriculum_distribution(
  p_session uuid,p_digest text,p_supplier uuid,p_distributor uuid,
  p_course_version uuid,p_offering_version uuid,p_price uuid,
  p_agreement uuid,p_mandate_end timestamptz,p_license_end timestamptz,p_revenue_agreement uuid
) RETURNS TABLE(agreement_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  da distribution_agreements%ROWTYPE;
  pr prices%ROWTYPE; terms_new jsonb; share_bps integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
  PERFORM becomuna_auth.require_manager(p_supplier);
  IF p_supplier IS NULL OR p_distributor IS NULL OR p_supplier=p_distributor
    OR p_agreement IS NULL THEN
    RAISE EXCEPTION 'invalid supplier or distributor' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-mandate/'||p_agreement::text,0));
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement FOR UPDATE;
  IF FOUND THEN
    IF da.offering_version_id IS DISTINCT FROM p_offering_version
      OR da.distributor_id IS DISTINCT FROM p_distributor OR da.valid_to IS DISTINCT FROM p_mandate_end
      OR da.curriculum_proposed_by IS DISTINCT FROM actor_id OR NOT da.terms @> jsonb_build_object(
        'supplierId',p_supplier,'courseVersionId',p_course_version,'priceId',p_price,
        'licenseValidTo',p_license_end,'revenueShareAgreementId',p_revenue_agreement) THEN
      RAISE EXCEPTION 'mandate payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT da.id,da.state;
    RETURN;
  END IF;
  IF (p_mandate_end IS NOT NULL AND p_mandate_end<=now())
    OR (p_license_end IS NOT NULL AND p_license_end<=now())
    OR (p_mandate_end IS NOT NULL AND (p_license_end IS NULL OR p_license_end>p_mandate_end))
    OR NOT EXISTS (SELECT 1 FROM organizations WHERE id=p_distributor AND status='active') THEN
    RAISE EXCEPTION 'invalid mandate validity' USING ERRCODE='check_violation';
  END IF;
  PERFORM cv.id FROM course_versions cv WHERE cv.id=p_course_version FOR SHARE;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=p_offering_version FOR SHARE;
  SELECT * INTO pr FROM prices WHERE id=p_price FOR SHARE;
  IF NOT becomuna_auth.curriculum_wholesale_product(p_course_version,p_offering_version,p_price,p_supplier) THEN
    RAISE EXCEPTION 'supplier product unavailable' USING ERRCODE='check_violation';
  END IF;
  IF p_revenue_agreement IS NOT NULL THEN
    PERFORM r.id FROM revenue_share_agreements r JOIN relationships rel ON rel.id=r.relationship_id WHERE r.id=p_revenue_agreement FOR SHARE OF r,rel;
    share_bps:=becomuna_auth.curriculum_revenue_share_rate(p_revenue_agreement,p_supplier,p_distributor);
  END IF;
  IF (pr.amount>0 AND share_bps IS NULL) OR (p_revenue_agreement IS NOT NULL AND share_bps IS NULL) THEN
    RAISE EXCEPTION 'explicit supplier revenue-share terms required' USING ERRCODE='check_violation';
  END IF;
  terms_new:=jsonb_build_object('kind','curriculum_distribution_v1',
    'offeringVersionId',p_offering_version,'courseVersionId',p_course_version,
    'supplierId',p_supplier,'distributorId',p_distributor,'usage','organization_instruction',
    'audience','all_active_organizations','licenseValidTo',p_license_end,
    'priceId',pr.id,'unitAmount',pr.amount,'currency',pr.currency,
    'revenueShareAgreementId',p_revenue_agreement,'supplierShareBps',share_bps);
  INSERT INTO distribution_agreements(id,offering_version_id,distributor_id,valid_from,valid_to,terms,state,curriculum_proposed_by)
    VALUES(p_agreement,p_offering_version,p_distributor,now(),p_mandate_end,terms_new,'draft',actor_id);
  RETURN QUERY SELECT p_agreement,'draft'::text;
END $$;

CREATE FUNCTION becomuna_auth.accept_curriculum_distribution(
  p_session uuid,p_digest text,p_agreement uuid
) RETURNS TABLE(agreement_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid; da distribution_agreements%ROWTYPE; supplier uuid; pr prices%ROWTYPE; share_agreement uuid; share_bps integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement;
  IF NOT FOUND OR da.curriculum_proposed_by IS NULL THEN
    RAISE EXCEPTION 'mandate not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(da.distributor_id);
  PERFORM becomuna_auth.require_manager(da.distributor_id);
  PERFORM cv.id FROM course_versions cv WHERE cv.id=(da.terms->>'courseVersionId')::uuid FOR SHARE;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=da.offering_version_id FOR SHARE;
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement FOR UPDATE;
  IF da.curriculum_accepted_by IS NOT NULL THEN
    IF da.curriculum_accepted_by IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'acceptance payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT da.id,da.state;
    RETURN;
  END IF;
  supplier:=(da.terms->>'supplierId')::uuid;
  SELECT * INTO pr FROM prices WHERE id=(da.terms->>'priceId')::uuid FOR SHARE;
  share_agreement:=(da.terms->>'revenueShareAgreementId')::uuid;
  IF share_agreement IS NOT NULL THEN
    PERFORM r.id FROM revenue_share_agreements r JOIN relationships rel ON rel.id=r.relationship_id WHERE r.id=share_agreement FOR SHARE OF r,rel;
    share_bps:=becomuna_auth.curriculum_revenue_share_rate(share_agreement,supplier,da.distributor_id);
  END IF;
  IF (pr.amount>0 AND share_bps IS NULL) OR (share_agreement IS NOT NULL AND (share_bps IS NULL OR share_bps IS DISTINCT FROM (da.terms->>'supplierShareBps')::integer)) THEN
    RAISE EXCEPTION 'supplier revenue-share terms changed or missing' USING ERRCODE='check_violation';
  END IF;
  IF da.state<>'draft' OR da.valid_from>now() OR (da.valid_to IS NOT NULL AND da.valid_to<=now())
    OR NOT EXISTS (SELECT 1 FROM organizations WHERE id=da.distributor_id AND status='active')
    OR NOT da.terms @> jsonb_build_object('supplierId',supplier,'distributorId',da.distributor_id,
      'unitAmount',pr.amount,'currency',pr.currency,'audience','all_active_organizations')
    OR ((da.terms->>'licenseValidTo')::timestamptz<=now()) IS TRUE
    OR NOT becomuna_auth.curriculum_wholesale_product((da.terms->>'courseVersionId')::uuid,
      da.offering_version_id,pr.id,supplier) THEN
    RAISE EXCEPTION 'mandate not acceptable' USING ERRCODE='check_violation';
  END IF;
  UPDATE distribution_agreements SET state='active',curriculum_accepted_by=actor_id,
    curriculum_accepted_at=now() WHERE id=da.id;
  RETURN QUERY SELECT da.id,'active'::text;
END $$;

-- Commercial delisting is not termination of the underlying rights agreement.
-- Submitted orders remain eligible for normal invoice/fulfillment checks;
-- existing licenses and their asset rights are unaffected by this transition.
CREATE FUNCTION becomuna_auth.withdraw_curriculum_listing(
 p_session uuid,p_digest text,p_organization uuid,p_agreement uuid
) RETURNS TABLE(agreement_id uuid,listing_state text,withdrawn_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; da distribution_agreements%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 PERFORM becomuna_auth.require_manager(p_organization);
 SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement FOR UPDATE;
 IF NOT FOUND OR da.curriculum_proposed_by IS NULL OR p_organization IS NULL
   OR NOT (da.distributor_id=p_organization OR (da.terms->>'supplierId')::uuid=p_organization) THEN
   RAISE EXCEPTION 'listing not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF da.curriculum_listing_withdrawn_at IS NOT NULL THEN
   RETURN QUERY SELECT da.id,'withdrawn'::text,da.curriculum_listing_withdrawn_at; RETURN; END IF;
 IF da.state<>'active' OR da.curriculum_accepted_at IS NULL THEN
   RAISE EXCEPTION 'listing not withdrawable' USING ERRCODE='check_violation'; END IF;
 UPDATE distribution_agreements SET curriculum_listing_withdrawn_at=clock_timestamp(),
   curriculum_listing_withdrawn_by=actor_id WHERE id=da.id RETURNING * INTO da;
 RETURN QUERY SELECT da.id,'withdrawn'::text,da.curriculum_listing_withdrawn_at;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_curriculum_listing(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.withdraw_curriculum_listing(uuid,text,uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

-- Shared listing eligibility for discovery and checkout. Never expose draft or
-- non-opted-in products. Buyer-specific asset grants remain a supported alternative.
CREATE FUNCTION becomuna_auth.curriculum_offer_eligible(p_buyer uuid,p_agreement uuid,p_price uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
 SELECT EXISTS (
  SELECT 1 FROM distribution_agreements da
  JOIN prices pr ON pr.id=p_price AND pr.offering_version_id=da.offering_version_id
  JOIN course_versions cv ON cv.id=(da.terms->>'courseVersionId')::uuid
  CROSS JOIN LATERAL becomuna_auth.curriculum_distribution_mandate(da.id,da.offering_version_id,cv.id,da.distributor_id) m
  JOIN LATERAL (SELECT cm.id FROM content_manifests cm WHERE cm.course_version_id=cv.id
    AND cm.published_at<=now() ORDER BY cm.published_at DESC,cm.id DESC LIMIT 1) manifest ON true
  WHERE da.id=p_agreement AND da.curriculum_proposed_by IS NOT NULL
   AND da.curriculum_accepted_by IS NOT NULL AND da.curriculum_accepted_at<=now()
   AND da.curriculum_listing_withdrawn_at IS NULL
   AND p_buyer NOT IN (m.supplier_id,da.distributor_id)
   AND EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_buyer AND o.status='active')
   AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1','usage','organization_instruction',
    'audience','all_active_organizations','supplierId',m.supplier_id,'distributorId',da.distributor_id,
    'priceId',pr.id,'unitAmount',pr.amount,'currency',pr.currency)
   AND (da.terms->>'licenseValidTo' IS NULL OR (da.terms->>'licenseValidTo')::timestamptz>now())
   AND becomuna_auth.curriculum_wholesale_product(cv.id,da.offering_version_id,pr.id,m.supplier_id)
   AND NOT EXISTS (
    SELECT 1 FROM content_manifest_items i JOIN assets asset ON asset.id=i.asset_id
    LEFT JOIN asset_rights_grants g ON g.id=i.rights_grant_id
    WHERE i.manifest_id=manifest.id AND (
     i.digest IS DISTINCT FROM asset.digest OR g.id IS NULL OR g.asset_id IS DISTINCT FROM i.asset_id
     OR g.purpose IS DISTINCT FROM i.usage_kind OR g.revoked_at IS NOT NULL OR g.valid_from>now()
     OR (g.valid_to IS NOT NULL AND g.valid_to<=now())
     OR (NOT becomuna_auth.curriculum_delegated_asset_right(da.id,cv.id,i.asset_id,i.usage_kind)
       AND NOT EXISTS(SELECT 1 FROM asset_rights_grants bg WHERE bg.asset_id=i.asset_id AND bg.grantee_id=p_buyer
       AND bg.purpose=i.usage_kind AND bg.revoked_at IS NULL AND bg.valid_from<=now() AND (bg.valid_to IS NULL OR bg.valid_to>now())))
    ))
   AND NOT EXISTS (SELECT 1 FROM course_units u JOIN lessons l ON l.unit_id=u.id
     JOIN activities act ON act.lesson_id=l.id JOIN activity_assets aa ON aa.activity_id=act.id
     WHERE u.course_version_id=cv.id AND NOT EXISTS(SELECT 1 FROM content_manifest_items i WHERE i.manifest_id=manifest.id AND i.asset_id=aa.asset_id))
 )
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_offer_eligible(uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_offer_eligible(uuid,uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

CREATE FUNCTION becomuna_auth.submit_curriculum_purchase(
  p_session uuid,p_digest text,p_buyer uuid,p_agreement uuid,
  p_price uuid,p_order uuid,p_line uuid,p_request uuid
) RETURNS TABLE(order_id uuid,line_id uuid,course_version_id uuid,price_id uuid,
  currency text,unit_amount numeric,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
  da distribution_agreements%ROWTYPE; pr prices%ROWTYPE; cv uuid;
BEGIN
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_buyer);
  actor_id:=becomuna_auth.require_finance_actor(p_session,p_digest,p_buyer);
  -- This whole-organization purchase requires organization-level finance authority.
  IF NOT becomuna_auth.actor_has_organization_permission(p_buyer,'write_finance') THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_request IS NULL OR p_order IS NULL OR p_line IS NULL THEN
    RAISE EXCEPTION 'purchase identity required' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-curriculum-purchase/'||p_request::text,0));
  SELECT * INTO po FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF po.buyer_organization_id IS DISTINCT FROM p_buyer THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO pl FROM purchase_order_lines WHERE id=p_line AND order_id=po.id;
    IF po.id IS DISTINCT FROM p_order OR pl.id IS NULL
      OR pl.curriculum_course_version_id IS NULL
      OR pl.curriculum_distribution_agreement_id IS DISTINCT FROM p_agreement
      OR pl.price_id IS DISTINCT FROM p_price THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT po.id,pl.id,pl.curriculum_course_version_id,pl.price_id,pl.currency,pl.unit_amount,po.state;
    RETURN;
  END IF;
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement;
  IF NOT FOUND OR da.curriculum_proposed_by IS NULL THEN
    RAISE EXCEPTION 'offer unavailable' USING ERRCODE='check_violation';
  END IF;
  cv:=(da.terms->>'courseVersionId')::uuid;
  PERFORM v.id FROM course_versions v WHERE v.id=cv FOR SHARE;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=da.offering_version_id FOR SHARE;
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement FOR SHARE;
  SELECT * INTO pr FROM prices WHERE id=p_price FOR SHARE;
  IF NOT becomuna_auth.curriculum_offer_eligible(p_buyer,da.id,pr.id) THEN
    RAISE EXCEPTION 'offer unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(id,buyer_organization_id,seller_organization_id,currency,request_key,state)
    VALUES(p_order,p_buyer,da.distributor_id,pr.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_organization_id,state,curriculum_course_version_id,curriculum_distribution_agreement_id)
    VALUES(p_line,p_order,da.offering_version_id,pr.id,1,pr.amount,pr.currency,p_buyer,'open',cv,da.id);
  RETURN QUERY SELECT p_order,p_line,cv,pr.id,pr.currency,pr.amount,'submitted'::text;
END $$;

-- Revoke privileges on the precise installed signatures. These functions are
-- new in this candidate; fail closed if a name is missing or has an overload.
DO $runtime$
DECLARE signature regprocedure; name_count integer;
BEGIN
  SELECT count(*) INTO name_count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='becomuna_auth' AND p.proname IN (
      'guard_curriculum_mandate','curriculum_wholesale_product',
      'propose_curriculum_distribution','accept_curriculum_distribution','submit_curriculum_purchase');
  IF name_count<>5 THEN RAISE EXCEPTION 'curriculum candidate ACL signature mismatch'; END IF;
  FOR signature IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='becomuna_auth' AND p.proname IN (
      'guard_curriculum_mandate','curriculum_wholesale_product',
      'propose_curriculum_distribution','accept_curriculum_distribution','submit_curriculum_purchase')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, becomuna_app',signature);
    IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM becomuna_api_runtime',signature);
    END IF;
  END LOOP;
END $runtime$;
-- No money moves here. The existing organization invoicing/verified allocation
-- path must be completed before paid purchase acceptance. No direct legal grant.


-- curriculum-commerce-candidate.sql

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


-- curriculum-licensed-adoption-candidate.sql

-- Unallocated candidate; apply only after commerce candidates in disposable verification.
-- Preserve non-marketplace adoption behavior pending separate legacy policy reconciliation.
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_marketplace_license_required(p_version uuid,p_operator uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM course_versions cv JOIN courses c ON c.id=cv.course_id
   JOIN offering_courses oc ON oc.course_version_id=cv.id
   JOIN distribution_agreements da ON da.offering_version_id=oc.offering_version_id
   WHERE cv.id=p_version AND c.publisher_id<>p_operator
     AND da.curriculum_accepted_at IS NOT NULL
     AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1','courseVersionId',cv.id)
 )
$fn$;
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_marketplace_license_valid(p_license uuid,p_version uuid,p_operator uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM content_licenses cl
   JOIN purchase_fulfillments pf ON pf.content_license_id=cl.id AND pf.state='active'
   JOIN purchase_order_lines pl ON pl.id=pf.line_id AND pl.state='fulfilled'
   JOIN purchase_orders po ON po.id=pl.order_id AND po.state='completed'
   WHERE cl.id=p_license AND cl.course_version_id=p_version AND cl.licensee_id=p_operator
     AND cl.status='active' AND cl.valid_from<=now() AND (cl.valid_to IS NULL OR cl.valid_to>now())
     AND pl.curriculum_course_version_id=p_version AND pl.beneficiary_organization_id=p_operator
     AND po.buyer_organization_id=p_operator
     AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1','usage','organization_instruction',
       'orderLineId',pl.id,'distributionAgreementId',pl.curriculum_distribution_agreement_id)
 )
$fn$;
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_adoption_accessible(p_adoption uuid,p_operation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM course_adoptions ca JOIN operations op ON op.id=ca.operation_id
   JOIN course_versions cv ON cv.id=ca.course_version_id
   WHERE ca.id=p_adoption AND ca.operation_id=p_operation AND op.status='active'
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
     AND cv.state='published'
     AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
       WHERE m.course_version_id=cv.id AND w.effective_at<=now() AND w.item_id IS NULL)
     AND CASE WHEN becomuna_auth.curriculum_marketplace_license_required(cv.id,op.operator_id)
       THEN becomuna_auth.curriculum_marketplace_license_valid(ca.license_id,cv.id,op.operator_id)
       WHEN ca.license_id IS NULL THEN true
       ELSE EXISTS (SELECT 1 FROM content_licenses cl WHERE cl.id=ca.license_id
         AND cl.course_version_id=cv.id AND cl.licensee_id=op.operator_id AND cl.status='active'
         AND cl.valid_from<=now() AND (cl.valid_to IS NULL OR cl.valid_to>now()))
     END
 )
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_marketplace_license_required(uuid,uuid),
 becomuna_auth.curriculum_marketplace_license_valid(uuid,uuid,uuid),
 becomuna_auth.curriculum_adoption_accessible(uuid,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_marketplace_license_required(uuid,uuid),
 becomuna_auth.curriculum_marketplace_license_valid(uuid,uuid,uuid),
 becomuna_auth.curriculum_adoption_accessible(uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_licensed_asset_right(p_license uuid,p_version uuid,p_operator uuid,p_asset uuid,p_usage text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
 SELECT becomuna_auth.curriculum_marketplace_license_valid(p_license,p_version,p_operator)
 AND EXISTS (SELECT 1 FROM content_licenses cl
   WHERE cl.id=p_license AND becomuna_auth.curriculum_delegated_asset_right(
      (cl.terms->>'distributionAgreementId')::uuid,p_version,p_asset,p_usage))
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_licensed_asset_right(uuid,uuid,uuid,uuid,text) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_licensed_asset_right(uuid,uuid,uuid,uuid,text) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_curriculum(p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_adoption uuid, p_class_adoption uuid)
 RETURNS TABLE(adoption_id uuid, class_adoption_id uuid, course_version_id uuid, class_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  version_row course_versions%ROWTYPE;
  current_version uuid;
  manifest uuid;
  operator uuid;
  actual_adoption uuid;
  selected_license uuid;
  needs_license boolean;
  existing_link class_curriculum_adoptions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT * INTO existing_link FROM class_curriculum_adoptions WHERE id=p_class_adoption;
  IF FOUND THEN
    IF existing_link.class_id IS DISTINCT FROM cls.id OR NOT EXISTS (
      SELECT 1 FROM course_adoptions ca WHERE ca.id=existing_link.adoption_id
        AND ca.operation_id=dep.operation_id AND ca.course_version_id=p_course_version
    ) THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
    IF existing_link.valid_from>now() OR (existing_link.valid_to IS NOT NULL AND existing_link.valid_to<=now())
       OR NOT becomuna_auth.curriculum_adoption_accessible(existing_link.adoption_id,dep.operation_id) THEN
      RAISE EXCEPTION 'curriculum adoption not accessible' USING ERRCODE='check_violation';
    END IF;
    RETURN QUERY SELECT existing_link.adoption_id,existing_link.id,p_course_version,cls.id;
    RETURN;
  END IF;
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version FOR SHARE;
  SELECT operator_id INTO operator FROM operations WHERE id=dep.operation_id;
  SELECT id INTO manifest FROM content_manifests WHERE course_version_id=p_course_version
    ORDER BY published_at DESC,id DESC LIMIT 1;
  IF version_row.state IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/course-adoption/' || dep.operation_id::text || '/' || p_course_version::text,0));
  SELECT id,license_id INTO actual_adoption,selected_license FROM course_adoptions
    WHERE operation_id=dep.operation_id AND course_version_id=p_course_version
      AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now());
  needs_license := becomuna_auth.curriculum_marketplace_license_required(p_course_version,operator);
  IF actual_adoption IS NOT NULL THEN
    IF NOT becomuna_auth.curriculum_adoption_accessible(actual_adoption,dep.operation_id) THEN
      RAISE EXCEPTION 'existing curriculum adoption is not accessible' USING ERRCODE='check_violation';
    END IF;
  ELSE
    IF needs_license THEN
      SELECT cl.id INTO selected_license FROM content_licenses cl
      WHERE cl.course_version_id=p_course_version AND cl.licensee_id=operator
        AND becomuna_auth.curriculum_marketplace_license_valid(cl.id,p_course_version,operator)
      ORDER BY cl.valid_to DESC NULLS FIRST,cl.valid_from,cl.id LIMIT 1 FOR SHARE OF cl;
      IF selected_license IS NULL OR NOT becomuna_auth.curriculum_marketplace_license_valid(selected_license,p_course_version,operator) THEN
        RAISE EXCEPTION 'fulfilled curriculum license required' USING ERRCODE='check_violation';
      END IF;
    END IF;
  END IF;
  IF (SELECT decision FROM publication_review_decisions WHERE course_version_id=version_row.id
       ORDER BY decided_at DESC,id DESC LIMIT 1) IS DISTINCT FROM 'approved'
     OR manifest IS NULL OR EXISTS (
       SELECT 1 FROM content_manifest_items i
       JOIN assets a ON a.id=i.asset_id
       LEFT JOIN asset_rights_grants g ON g.id=i.rights_grant_id
       WHERE i.manifest_id=manifest AND (
         g.id IS NULL OR g.asset_id IS DISTINCT FROM i.asset_id OR g.purpose IS DISTINCT FROM i.usage_kind
         OR g.revoked_at IS NOT NULL OR g.valid_from>now() OR (g.valid_to IS NOT NULL AND g.valid_to<=now())
         OR i.digest IS DISTINCT FROM a.digest OR (NOT becomuna_auth.curriculum_licensed_asset_right(selected_license,p_course_version,operator,i.asset_id,i.usage_kind)
           AND NOT EXISTS (
           SELECT 1 FROM asset_rights_grants applicable
           WHERE applicable.asset_id=i.asset_id AND applicable.grantee_id=operator
             AND applicable.purpose=i.usage_kind AND applicable.revoked_at IS NULL
             AND applicable.valid_from<=now() AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
         ))
       )
     ) OR EXISTS (
       SELECT 1 FROM course_units u JOIN lessons l ON l.unit_id=u.id
       JOIN activities a ON a.lesson_id=l.id JOIN activity_assets aa ON aa.activity_id=a.id
       WHERE u.course_version_id=version_row.id AND NOT EXISTS (
         SELECT 1 FROM content_manifest_items i WHERE i.manifest_id=manifest AND i.asset_id=aa.asset_id
       )
     ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM content_withdrawals w
    JOIN content_manifests m ON m.id = w.manifest_id
    WHERE m.course_version_id = version_row.id AND w.effective_at <= now()
  ) THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cv.id INTO current_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL
  LIMIT 1;
  IF current_version IS NOT NULL AND current_version <> version_row.id THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  IF actual_adoption IS NULL THEN
    INSERT INTO course_adoptions(id,operation_id,course_version_id,license_id,approved_by,valid_from)
    VALUES(p_adoption,dep.operation_id,p_course_version,selected_license,actor_id,now());
    actual_adoption := p_adoption;
  END IF;
  INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from)
  VALUES (p_class_adoption, cls.id, actual_adoption, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM class_curriculum_adoptions
    WHERE id = p_class_adoption AND class_id = cls.id AND adoption_id = actual_adoption
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT actual_adoption, p_class_adoption, version_row.id, cls.id;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_class_curriculum(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(activity_id uuid, lesson_id uuid, lesson_title text, unit_id uuid, unit_title text, activity_title text, kind text, configuration jsonb, lesson_position integer, activity_position integer, completed_at timestamp with time zone, asset_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT a.id,l.id,l.title,u.id,u.title,a.title,a.kind,a.configuration,l.position,a.position,
        (SELECT min(ac.completed_at) FROM activity_completions ac JOIN class_enrollments own
          ON own.id=ac.class_enrollment_id
         WHERE own.class_id=p_class AND own.person_id=becomuna_auth.actor() AND ac.activity_id=a.id),
        COALESCE((SELECT array_agg(aa.asset_id ORDER BY aa.position,aa.id)
          FROM activity_assets aa WHERE aa.activity_id=a.id),ARRAY[]::uuid[])
 FROM classes c
 JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
  AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN course_units u ON u.course_version_id=ca.course_version_id
 JOIN lessons l ON l.unit_id=u.id
 JOIN activities a ON a.lesson_id=l.id
 WHERE c.id=p_class AND (p_after IS NULL OR a.id>p_after)
 AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 AND (
   EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id
     AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()))
   OR EXISTS(SELECT 1 FROM class_staff_assignments ca2 WHERE ca2.class_id=c.id
     AND ca2.person_id=becomuna_auth.actor()
     AND ca2.valid_from<=now() AND (ca2.valid_to IS NULL OR ca2.valid_to>now()))
 )
 ORDER BY a.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101)
$function$;

-- Reuse the existing authenticated Learning event command and its replay,
-- session and enrollment semantics. Completion remains derived from recorded
-- evidence; loss of a license must not erase valid historical learning.
CREATE OR REPLACE FUNCTION becomuna_auth.record_learner_activity(
 p_session uuid,p_digest text,p_study uuid,p_event uuid,p_activity uuid,
 p_key text,p_kind text,p_occurred timestamptz,p_payload jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE st learner_study_sessions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session THEN
  RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,st.class_enrollment_id);
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   AND study_session_id=p_study AND activity_id=p_activity AND client_event_key=p_key
   AND event_kind=p_kind AND occurred_at=p_occurred AND payload=p_payload)
 THEN RETURN p_event; END IF;
 IF st.state<>'active' OR p_occurred IS NULL OR p_occurred<st.last_activity_at
   OR p_occurred>clock_timestamp() OR p_key IS NULL OR btrim(p_key)=''
   OR p_kind IS NULL OR btrim(p_kind)='' OR p_payload IS NULL
 THEN RAISE EXCEPTION 'invalid study activity' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   OR (study_session_id=p_study AND client_event_key=p_key))
 THEN RAISE EXCEPTION 'activity idempotency conflict' USING ERRCODE='unique_violation'; END IF;
 -- A new event is a current exercise of the adopted instructional rights.
 -- Exact replays above remain historical receipts; client timestamps cannot
 -- authorize new writes after commercial access is lost.
 IF NOT EXISTS (
   SELECT 1 FROM class_enrollments ce
   JOIN deployments d ON d.id=ce.deployment_id
   JOIN class_curriculum_adoptions cca ON cca.class_id=ce.class_id
     AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
   JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=d.operation_id
   JOIN course_units u ON u.course_version_id=ca.course_version_id
   JOIN lessons l ON l.unit_id=u.id
   JOIN activities a ON a.lesson_id=l.id
   WHERE ce.id=st.class_enrollment_id AND a.id=p_activity
     AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 ) THEN RAISE EXCEPTION 'curriculum activity not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO learner_activity_events(
   id,class_enrollment_id,study_session_id,activity_id,client_event_key,event_kind,occurred_at,payload
 ) VALUES(p_event,st.class_enrollment_id,p_study,p_activity,p_key,p_kind,p_occurred,p_payload);
 RETURN p_event;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_learner_curriculum_file(p_session uuid, p_digest text, p_class uuid, p_activity uuid, p_asset uuid)
 RETURNS TABLE(asset_id uuid, content_type text, byte_size integer, organization_id uuid, class_organization_id uuid, operation_id uuid, sha256 text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY
  SELECT DISTINCT f.id,f.content_type,f.byte_size,f.organization_id,
    op.operator_id,op.id,f.sha256
  FROM classes c
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.status='active'
  JOIN class_enrollments ce ON ce.class_id=c.id AND ce.operation_id=op.id
  JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  JOIN activity_assets aa ON aa.activity_id=a.id
  JOIN assets asset ON asset.id=aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id=asset.id
    AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
    AND f.content_type=asset.mime_type AND f.state='verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  JOIN LATERAL (
    SELECT m.id FROM content_manifests m WHERE m.course_version_id=cv.id
      AND m.published_at<=now() ORDER BY m.published_at DESC,m.id DESC LIMIT 1
  ) manifest ON true
  JOIN content_manifest_items item ON item.manifest_id=manifest.id
    AND item.asset_id=asset.id AND item.digest=asset.digest AND item.usage_kind='instruction'
  JOIN asset_rights_grants pinned ON pinned.id=item.rights_grant_id
    AND pinned.asset_id=asset.id AND pinned.purpose=item.usage_kind
    AND pinned.revoked_at IS NULL AND pinned.valid_from<=now()
    AND (pinned.valid_to IS NULL OR pinned.valid_to>now())
  WHERE c.id=p_class AND a.id=p_activity AND asset.id=p_asset
    AND becomuna_auth.curriculum_adoption_accessible(ca.id,op.id)
    AND ce.person_id=v_actor AND ce.state='active' AND ce.starts_at<=now()
    AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND (SELECT review.decision FROM publication_review_decisions review
      WHERE review.course_version_id=cv.id
      ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
    AND (becomuna_auth.curriculum_licensed_asset_right(ca.license_id,cv.id,op.operator_id,asset.id,item.usage_kind)
      OR EXISTS (
      SELECT 1 FROM asset_rights_grants applicable
      WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
        AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
        AND applicable.valid_from<=now()
        AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
    ))
    AND (ca.license_id IS NULL OR EXISTS (
      SELECT 1 FROM content_licenses license
      WHERE license.id=ca.license_id AND license.course_version_id=cv.id
        AND license.licensee_id=op.operator_id AND license.status='active'
        AND license.valid_from<=now()
        AND (license.valid_to IS NULL OR license.valid_to>now())
    ))
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests wm ON wm.id=w.manifest_id
      WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
        AND (w.item_id IS NULL OR EXISTS (
          SELECT 1 FROM content_manifest_items wi
          WHERE wi.id=w.item_id AND wi.asset_id=asset.id
        ))
    );
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_eligible_media(p_occurrence uuid, p_asset uuid)
 RETURNS TABLE(asset_id uuid, upload_id uuid, activity_id uuid, title text, content_type text, byte_size integer, organization_id uuid, class_organization_id uuid, operation_id uuid, sha256 text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (asset.id) asset.id,f.id,a.id,a.title,f.content_type,f.byte_size,f.organization_id,
    op.operator_id,op.id,f.sha256
  FROM class_sessions session_row
  JOIN classes c ON c.id=session_row.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.status='active'
  JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  JOIN session_activities sa ON sa.session_id=session_row.id AND sa.activity_id=a.id
  JOIN activity_assets aa ON aa.activity_id=a.id
  JOIN assets asset ON asset.id=aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id=asset.id
    AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
    AND f.content_type=asset.mime_type AND f.state='verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  JOIN LATERAL (
    SELECT m.id FROM content_manifests m WHERE m.course_version_id=cv.id
      AND m.published_at<=now() ORDER BY m.published_at DESC,m.id DESC LIMIT 1
  ) manifest ON true
  JOIN content_manifest_items item ON item.manifest_id=manifest.id
    AND item.asset_id=asset.id AND item.digest=asset.digest AND item.usage_kind='instruction'
  JOIN asset_rights_grants pinned ON pinned.id=item.rights_grant_id
    AND pinned.asset_id=asset.id AND pinned.purpose=item.usage_kind
    AND pinned.revoked_at IS NULL AND pinned.valid_from<=now()
    AND (pinned.valid_to IS NULL OR pinned.valid_to>now())
  WHERE session_row.id=p_occurrence
    AND becomuna_auth.curriculum_adoption_accessible(ca.id,op.id)
    AND c.state='active' AND d.state='active'
    AND (p_asset IS NULL OR asset.id=p_asset)
    AND f.content_type IN ('video/mp4','video/webm')
    AND (SELECT review.decision FROM publication_review_decisions review
      WHERE review.course_version_id=cv.id
      ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
    AND (becomuna_auth.curriculum_licensed_asset_right(ca.license_id,cv.id,op.operator_id,asset.id,item.usage_kind)
      OR EXISTS (
      SELECT 1 FROM asset_rights_grants applicable
      WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
        AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
        AND applicable.valid_from<=now()
        AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
    ))
    AND (ca.license_id IS NULL OR EXISTS (
      SELECT 1 FROM content_licenses license
      WHERE license.id=ca.license_id AND license.course_version_id=cv.id
        AND license.licensee_id=op.operator_id AND license.status='active'
        AND license.valid_from<=now()
        AND (license.valid_to IS NULL OR license.valid_to>now())
    ))
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests wm ON wm.id=w.manifest_id
      WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
        AND (w.item_id IS NULL OR EXISTS (
          SELECT 1 FROM content_manifest_items wi
          WHERE wi.id=w.item_id AND wi.asset_id=asset.id
        ))
    ) ORDER BY asset.id,sa.position,a.id,f.id;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_discussion_lesson(p_class uuid, p_lesson uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT p_lesson IS NULL OR EXISTS(
 SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
 JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=d.operation_id
 JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
 JOIN course_units u ON u.course_version_id=cv.id JOIN lessons l ON l.unit_id=u.id
 WHERE c.id=p_class AND l.id=p_lesson
 AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
  WHERE m.course_version_id=cv.id AND w.effective_at<=now()))
$function$;


-- curriculum-refund-candidate.sql

-- Unallocated candidate; existing refund operation and ledger. Full reversal follows
-- personal rights disposition. Partial refund is financial only pending policy approval.
-- Disposable verification only; do not apply to primary.
CREATE OR REPLACE FUNCTION becomuna_auth.reconcile_personal_purchase_refund(p_session uuid, p_digest text, p_order uuid, p_refund uuid, p_allocation uuid, p_request uuid)
 RETURNS TABLE(allocation_id uuid, invoice_line_id uuid, amount numeric, allocated numeric, outstanding numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; pay payments%ROWTYPE;
 rf refunds%ROWTYPE; prior payment_line_allocations%ROWTYPE;
 applied numeric; remaining_refund numeric; original_net numeric; net numeric;
 institutional boolean; v_license uuid;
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
 institutional:=po.buyer_organization_id IS NOT NULL;
 IF institutional THEN
  PERFORM becomuna_auth.require_curriculum_record_workspace(po.seller_organization_id);
  IF NOT becomuna_auth.actor_has_organization_permission(po.seller_organization_id,'write_finance') THEN
   RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF pl.curriculum_course_version_id IS NULL OR pl.curriculum_distribution_agreement_id IS NULL
     OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
     OR pl.beneficiary_person_id IS NOT NULL OR pl.requested_deployment_id IS NOT NULL OR pl.quantity<>1 THEN
   RAISE EXCEPTION 'curriculum purchase pin required' USING ERRCODE='check_violation';
  END IF;
 END IF;
 SELECT * INTO rf FROM refunds WHERE id=p_refund;
 SELECT * INTO pay FROM payments WHERE id=rf.payment_id;
 SELECT * INTO inv FROM invoices WHERE id=pay.invoice_id FOR UPDATE;
 IF inv.id IS NULL OR inv.payer_person_id IS DISTINCT FROM po.buyer_person_id
    OR inv.payer_id IS DISTINCT FROM po.buyer_organization_id
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id
    OR inv.currency IS DISTINCT FROM po.currency THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id IS NOT DISTINCT FROM po.buyer_person_id
   AND o.payer_organization_id IS NOT DISTINCT FROM po.buyer_organization_id
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount*pl.quantity
   AND l.currency=po.currency FOR UPDATE OF l;
 IF NOT FOUND OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO pay FROM payments WHERE id=rf.payment_id AND invoice_id=inv.id FOR UPDATE;
 SELECT * INTO rf FROM refunds WHERE id=p_refund AND payment_id=pay.id FOR UPDATE;
 SELECT * INTO prior FROM payment_line_allocations WHERE payment_id=pay.id AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_allocation OR prior.invoice_line_id IS DISTINCT FROM il.id
     OR prior.refund_id IS DISTINCT FROM rf.id OR prior.allocated_by IS DISTINCT FROM a THEN
   RAISE EXCEPTION 'refund allocation conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,il.id,prior.amount,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
  RETURN;
 END IF;
 IF inv.state<>'issued' OR il.invoice_state<>'issued' OR pay.state IS DISTINCT FROM 'settled'
    OR rf.state IS DISTINCT FROM 'settled' OR pay.currency IS DISTINCT FROM po.currency
    OR NOT EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.refund_id=rf.id
       AND e.provider=pay.provider AND e.provider_account=pay.provider_account AND e.state='applied'
       AND (NOT institutional OR (e.verified_at IS NOT NULL AND e.event_kind='refund.settled'))) THEN
  RAISE EXCEPTION 'verified settled refund required' USING ERRCODE='check_violation';
 END IF;
 SELECT rf.amount-COALESCE(sum(x.amount),0) INTO remaining_refund
 FROM payment_line_allocations x WHERE x.refund_id=rf.id;
 SELECT COALESCE(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0)
 INTO original_net FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il.id;
 applied:=least(remaining_refund,original_net);
 IF applied IS NULL OR applied<=0 THEN
  RAISE EXCEPTION 'no reversible allocation' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO payment_line_allocations(id,payment_id,refund_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
 VALUES(p_allocation,pay.id,rf.id,inv.id,il.id,po.currency,applied,now(),a,p_request);
 SELECT b.allocated INTO net FROM invoice_line_balance(il.id) b;
 IF net=0 AND pl.state='fulfilled' AND institutional THEN
  SELECT cl.id INTO STRICT v_license FROM purchase_fulfillments pf
  JOIN content_licenses cl ON cl.id=pf.content_license_id
  WHERE pf.line_id=pl.id AND pf.state='active'
    AND cl.course_version_id=pl.curriculum_course_version_id
    AND cl.licensee_id=po.buyer_organization_id
    AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1',
      'usage','organization_instruction','orderLineId',pl.id,
      'distributionAgreementId',pl.curriculum_distribution_agreement_id)
  FOR UPDATE OF cl,pf;
  UPDATE content_licenses SET status='revoked' WHERE id=v_license;
  UPDATE purchase_fulfillments SET state='refunded'
   WHERE line_id=pl.id AND content_license_id=v_license AND state='active';
  UPDATE purchase_order_lines SET state='refunded' WHERE id=pl.id;
 ELSIF net=0 AND pl.state='fulfilled' THEN
  UPDATE entitlements e SET state='revoked'
  FROM purchase_fulfillments f WHERE f.line_id=pl.id AND f.entitlement_id=e.id
    AND f.state='active' AND e.person_id=po.buyer_person_id
    AND e.offering_version_id=pl.offering_version_id;
  UPDATE purchase_fulfillments SET state='refunded' WHERE line_id=pl.id AND state='active' AND entitlement_id IS NOT NULL;
  UPDATE purchase_order_lines SET state='refunded' WHERE id=pl.id;
 END IF;
 RETURN QUERY SELECT p_allocation,il.id,applied,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
END $function$;


-- curriculum-supplier-earnings-candidate.sql

-- Unallocated candidate. Reuses partner_payables; never issues a payout.
-- Compensation is explicitly snapshotted at supplier proposal and operator acceptance.
-- A payment is attributed to one exact curriculum line and payable. Split-payment
-- rounding and multi-line orders require separate approved policy; fail closed here.
CREATE FUNCTION becomuna_auth.curriculum_supplier_earnings(p_session uuid,p_digest text,p_order uuid,p_payment uuid)
RETURNS TABLE(order_line_id uuid,supplier_id uuid,agreement_id uuid,currency text,net_collected numeric,earned numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 da distribution_agreements%ROWTYPE; cl content_licenses%ROWTYPE; pay payments%ROWTYPE;
 supplier uuid; share_agreement uuid; bps integer; net numeric; digits integer; il_id uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_organization_id IS NULL THEN
   RAISE EXCEPTION 'earnings not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_curriculum_record_workspace(po.seller_organization_id);
 PERFORM becomuna_auth.require_finance_actor(p_session,p_digest,po.seller_organization_id);
 IF NOT becomuna_auth.actor_has_organization_permission(po.seller_organization_id,'write_finance') THEN
   RAISE EXCEPTION 'earnings not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=po.id)<>1 OR po.state<>'completed' THEN
   RAISE EXCEPTION 'completed single-line purchase required' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=po.id FOR UPDATE;
 SELECT * INTO da FROM distribution_agreements WHERE id=pl.curriculum_distribution_agreement_id;
 SELECT lic.* INTO STRICT cl FROM purchase_fulfillments pf JOIN content_licenses lic ON lic.id=pf.content_license_id
 WHERE pf.line_id=pl.id AND pf.state IN ('active','refunded')
  AND lic.course_version_id=pl.curriculum_course_version_id AND lic.licensee_id=po.buyer_organization_id
  AND lic.terms @> jsonb_build_object('kind','curriculum_distribution_v1','orderLineId',pl.id,'distributionAgreementId',da.id,'acceptedTerms',da.terms);
 supplier:=(da.terms->>'supplierId')::uuid; share_agreement:=(da.terms->>'revenueShareAgreementId')::uuid;
 bps:=(da.terms->>'supplierShareBps')::integer;
 IF da.curriculum_accepted_at IS NULL OR da.curriculum_accepted_at>po.created_at OR da.distributor_id<>po.seller_organization_id
   OR pl.beneficiary_organization_id IS DISTINCT FROM po.buyer_organization_id
   OR share_agreement IS NULL OR bps IS NULL OR bps NOT BETWEEN 0 AND 10000
   OR supplier IS NULL OR NOT EXISTS(SELECT 1 FROM revenue_share_agreements r JOIN relationships rel ON rel.id=r.relationship_id
     JOIN entity_refs src ON src.id=rel.source_id JOIN entity_refs dst ON dst.id=rel.target_id
     WHERE r.id=share_agreement AND src.organization_id=supplier AND dst.organization_id=po.seller_organization_id
       AND r.curriculum_decision='accepted'
       AND r.terms->'supplierShareBps'=da.terms->'supplierShareBps') THEN
   RAISE EXCEPTION 'accepted supplier compensation required' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment;
 SELECT il.id INTO il_id FROM invoices inv JOIN invoice_lines il ON il.invoice_id=inv.id
 JOIN financial_obligations fo ON fo.id=il.obligation_id
 WHERE inv.id=pay.invoice_id AND inv.issuer_id=po.seller_organization_id AND inv.payer_id=po.buyer_organization_id
   AND inv.currency=po.currency AND il.price_id=pl.price_id AND il.currency=po.currency
   AND il.amount=pl.unit_amount AND fo.reference='purchase-line:'||pl.id::text
   AND fo.payer_organization_id=po.buyer_organization_id AND fo.issuer_id=po.seller_organization_id
 FOR UPDATE OF inv,il,fo;
 IF il_id IS NULL THEN RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment FOR UPDATE;
 IF pay.state<>'settled' OR pay.currency<>po.currency OR NOT EXISTS(
  SELECT 1 FROM payment_provider_events e WHERE e.payment_id=pay.id AND e.provider=pay.provider AND e.provider_account=pay.provider_account
   AND e.state='applied' AND e.verified_at IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il_id AND x.refund_id IS NULL)
 OR EXISTS(SELECT 1 FROM payment_line_allocations x WHERE (x.invoice_line_id=il_id AND x.payment_id<>pay.id) OR (x.payment_id=pay.id AND x.invoice_line_id<>il_id)) THEN
   RAISE EXCEPTION 'verified single-payment allocation required' USING ERRCODE='check_violation'; END IF;
 -- Refuse accrual while a provider refund is unresolved or not fully reconciled.
 IF EXISTS(SELECT 1 FROM refunds rf WHERE rf.payment_id=pay.id AND (rf.state='pending' OR
    (rf.state='settled' AND rf.amount IS DISTINCT FROM (SELECT COALESCE(sum(x.amount),0) FROM payment_line_allocations x WHERE x.refund_id=rf.id)))) THEN
   RAISE EXCEPTION 'refund reconciliation required' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0) INTO net
 FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il_id;
 SELECT minor_units INTO digits FROM currencies c WHERE c.code=po.currency;
 IF net<0 OR net>pl.unit_amount OR digits IS NULL THEN RAISE EXCEPTION 'invalid earnings basis' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY SELECT pl.id,supplier,share_agreement,po.currency,net,round(net*bps/10000::numeric,digits);
END $$;

CREATE FUNCTION becomuna_auth.accrue_curriculum_supplier_payable(p_session uuid,p_digest text,p_order uuid,p_payment uuid,p_payable uuid)
RETURNS TABLE(payable_id uuid,amount numeric,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE e record; pp partner_payables%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM becomuna_auth.curriculum_supplier_earnings(p_session,p_digest,p_order,p_payment);
 -- Parent payment is already locked by earnings; serialize all candidate writers.
 IF (SELECT count(*) FROM partner_payables WHERE agreement_id=e.agreement_id AND payment_id=p_payment AND payee_id=e.supplier_id)>1 THEN
   RAISE EXCEPTION 'ambiguous supplier payables require reconciliation' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO pp FROM partner_payables WHERE agreement_id=e.agreement_id AND payment_id=p_payment AND payee_id=e.supplier_id FOR UPDATE;
 IF FOUND THEN
  IF pp.id IS DISTINCT FROM p_payable OR pp.currency IS DISTINCT FROM e.currency THEN
   RAISE EXCEPTION 'payable payload conflict' USING ERRCODE='unique_violation'; END IF;
  IF pp.amount=e.earned AND pp.state IN ('pending','approved','paid','cancelled') THEN
   RETURN QUERY SELECT pp.id,pp.amount,pp.state; RETURN;
  END IF;
  IF pp.state<>'pending' THEN
   RAISE EXCEPTION 'approved or paid earnings require correction workflow' USING ERRCODE='check_violation'; END IF;
  UPDATE partner_payables SET amount=e.earned,state=CASE WHEN e.earned=0 THEN 'cancelled' ELSE 'pending' END WHERE id=pp.id RETURNING * INTO pp;
 ELSE
  IF e.earned=0 THEN RETURN; END IF;
  INSERT INTO partner_payables(id,agreement_id,payment_id,payee_id,amount,currency,state)
   VALUES(p_payable,e.agreement_id,p_payment,e.supplier_id,e.earned,e.currency,'pending') RETURNING * INTO pp;
 END IF;
 RETURN QUERY SELECT pp.id,pp.amount,pp.state;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_supplier_earnings(uuid,text,uuid,uuid),
 becomuna_auth.accrue_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_supplier_earnings(uuid,text,uuid,uuid),
 becomuna_auth.accrue_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-distribution-rights-candidate.sql

-- Unallocated AR-13 candidate: owner-managed distribution grants over existing assets.
-- No new rights table, no buyer grant, no storage access from this command.
-- Organization management authority is required: operation-only catalog rights do
-- not authorize distribution of the organization's intellectual property.
CREATE OR REPLACE FUNCTION becomuna_auth.grant_curriculum_distribution_right(
 p_session uuid,p_digest text,p_supplier uuid,p_distributor uuid,
 p_asset uuid,p_grant uuid,p_valid_to timestamptz
) RETURNS TABLE(grant_id uuid,asset_id uuid,grantee_id uuid,valid_to timestamptz,revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE a assets%ROWTYPE; g asset_rights_grants%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
 PERFORM becomuna_auth.require_manager(p_supplier);
 IF p_supplier IS NULL OR p_distributor IS NULL OR p_supplier=p_distributor OR p_grant IS NULL
    OR NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_supplier AND o.status='active') THEN
  RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO a FROM assets WHERE id=p_asset AND owner_id=p_supplier FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-distribution-grant/'||p_grant::text,0));
 SELECT * INTO g FROM asset_rights_grants WHERE id=p_grant FOR UPDATE;
 IF FOUND THEN
  IF g.asset_id IS DISTINCT FROM p_asset OR g.grantee_id IS DISTINCT FROM p_distributor
    OR g.purpose IS DISTINCT FROM 'distribution' OR g.valid_to IS DISTINCT FROM p_valid_to THEN
   RAISE EXCEPTION 'distribution grant payload conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at; RETURN;
 END IF;
 IF (p_valid_to IS NOT NULL AND p_valid_to<=now())
  OR NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_distributor AND o.status='active')
  OR NOT EXISTS(SELECT 1 FROM asset_rights_grants r WHERE r.asset_id=a.id AND r.grantee_id=p_supplier
    AND r.purpose='instruction' AND r.revoked_at IS NULL AND r.valid_from<=now()
    AND (r.valid_to IS NULL OR r.valid_to>now()))
  OR EXISTS(SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id=a.id)
  OR EXISTS(SELECT 1 FROM file_upload_intents f WHERE f.activated_asset_id=a.id
    AND (f.recipient_id IS NOT NULL OR f.assignment_revision_id IS NOT NULL)) THEN
   RAISE EXCEPTION 'asset distribution rights unavailable' USING ERRCODE='check_violation'; END IF;
 -- Do not create overlapping live distribution grants; a revoked or expired
 -- grant remains historical and a replacement requires an explicit new identity.
 IF EXISTS(SELECT 1 FROM asset_rights_grants r WHERE r.asset_id=a.id AND r.grantee_id=p_distributor
    AND r.purpose='distribution' AND r.revoked_at IS NULL AND (r.valid_to IS NULL OR r.valid_to>now())) THEN
  RAISE EXCEPTION 'active distribution grant already exists' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from,valid_to)
 VALUES(p_grant,a.id,p_distributor,'distribution',now(),p_valid_to) RETURNING * INTO g;
 RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at;
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_curriculum_distribution_right(
 p_session uuid,p_digest text,p_supplier uuid,p_grant uuid
) RETURNS TABLE(grant_id uuid,asset_id uuid,grantee_id uuid,valid_to timestamptz,revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; g asset_rights_grants%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
 PERFORM becomuna_auth.require_manager(p_supplier);
 -- Match the asset owner, not the grantee or any purchasing institution.
 PERFORM a.id FROM assets a JOIN asset_rights_grants r ON r.asset_id=a.id
 WHERE r.id=p_grant AND a.owner_id=p_supplier AND r.purpose='distribution' FOR UPDATE OF a;
 IF NOT FOUND THEN RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO STRICT g FROM asset_rights_grants WHERE id=p_grant FOR UPDATE;
 IF g.revoked_at IS NULL THEN
  UPDATE asset_rights_grants SET revoked_at=now(),revoked_by=actor_id WHERE id=g.id RETURNING * INTO g;
 END IF;
 RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_curriculum_distribution_right(uuid,text,uuid,uuid,uuid,uuid,timestamptz),
 becomuna_auth.revoke_curriculum_distribution_right(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.grant_curriculum_distribution_right(uuid,text,uuid,uuid,uuid,uuid,timestamptz),
 becomuna_auth.revoke_curriculum_distribution_right(uuid,text,uuid,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-marketplace-read-candidate.sql

-- Unallocated read contracts. No raw table access, private draft leakage,
-- storage locators, supplier compensation terms or buyer identities in discovery.
-- Organization scope is explicit; site-only staff do not acquire org-wide rights.
CREATE FUNCTION becomuna_auth.require_curriculum_library_actor(p_session uuid,p_digest text,p_organization uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_organization AND o.status='active')
 OR NOT (becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
 OR becomuna_auth.actor_has_organization_permission(p_organization,'write_catalog')
 OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
 OR becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')) THEN
  RAISE EXCEPTION 'curriculum organization not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
END $fn$;

CREATE FUNCTION becomuna_auth.list_curriculum_marketplace(p_session uuid,p_digest text,p_buyer uuid,p_search text,p_limit integer,p_after uuid)
RETURNS TABLE(listing_id uuid,course_id uuid,course_version_id uuid,title text,revision integer,
 supplier_id uuid,supplier_name text,distributor_id uuid,distributor_name text,price_id uuid,currency text,
 unit_amount numeric,license_valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_curriculum_library_actor(p_session,p_digest,p_buyer);
 IF length(COALESCE(p_search,''))>200 THEN RAISE EXCEPTION 'search exceeds limit' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY SELECT da.id,c.id,cv.id,cv.title,cv.revision,s.id,s.name,d.id,d.name,pr.id,pr.currency,pr.amount,
 (da.terms->>'licenseValidTo')::timestamptz
 FROM distribution_agreements da
 JOIN course_versions cv ON cv.id::text=da.terms->>'courseVersionId' AND da.terms->>'kind'='curriculum_distribution_v1'
 JOIN courses c ON c.id=cv.course_id JOIN organizations s ON s.id=c.publisher_id
 JOIN organizations d ON d.id=da.distributor_id
 JOIN prices pr ON pr.id::text=da.terms->>'priceId'
 WHERE da.curriculum_accepted_at IS NOT NULL AND da.curriculum_listing_withdrawn_at IS NULL
 AND (p_after IS NULL OR da.id>p_after)
 AND (COALESCE(btrim(p_search),'')='' OR strpos(lower(cv.title),lower(btrim(p_search)))>0
 OR strpos(lower(s.name),lower(btrim(p_search)))>0)
 AND becomuna_auth.curriculum_offer_eligible(p_buyer,da.id,pr.id)
 ORDER BY da.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $fn$;

CREATE FUNCTION becomuna_auth.list_acquired_curriculum(p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid)
RETURNS TABLE(license_id uuid,course_id uuid,course_version_id uuid,title text,revision integer,
 supplier_id uuid,supplier_name text,order_id uuid,listing_id uuid,license_status text,fulfillment_state text,
 valid_from timestamptz,valid_to timestamptz,license_effective boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_curriculum_library_actor(p_session,p_digest,p_organization);
 RETURN QUERY SELECT cl.id,c.id,cv.id,cv.title,cv.revision,s.id,s.name,po.id,pl.curriculum_distribution_agreement_id,
 cl.status,pf.state,cl.valid_from,cl.valid_to,becomuna_auth.curriculum_marketplace_license_valid(cl.id,cv.id,p_organization)
 FROM content_licenses cl JOIN course_versions cv ON cv.id=cl.course_version_id
 JOIN courses c ON c.id=cv.course_id JOIN organizations s ON s.id=c.publisher_id
 JOIN purchase_fulfillments pf ON pf.content_license_id=cl.id
 JOIN purchase_order_lines pl ON pl.id=pf.line_id
 JOIN purchase_orders po ON po.id=pl.order_id
 WHERE cl.licensee_id=p_organization AND po.buyer_organization_id=p_organization
 AND pl.beneficiary_organization_id=p_organization AND pl.curriculum_course_version_id=cv.id
 AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1','orderLineId',pl.id,'distributionAgreementId',pl.curriculum_distribution_agreement_id)
 AND (p_after IS NULL OR cl.id>p_after)
 ORDER BY cl.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $fn$;

CREATE FUNCTION becomuna_auth.list_managed_curriculum_listings(p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid)
RETURNS TABLE(listing_id uuid,course_version_id uuid,title text,revision integer,supplier_id uuid,distributor_id uuid,
 price_id uuid,currency text,unit_amount numeric,agreement_state text,listing_state text,withdrawn_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_curriculum_library_actor(p_session,p_digest,p_organization);
 IF NOT (becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
 OR becomuna_auth.actor_has_organization_permission(p_organization,'write_catalog')) THEN
  RAISE EXCEPTION 'listing administration not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT da.id,cv.id,cv.title,cv.revision,c.publisher_id,da.distributor_id,pr.id,
 da.terms->>'currency',(da.terms->>'unitAmount')::numeric,da.state,
 CASE WHEN da.curriculum_listing_withdrawn_at IS NOT NULL THEN 'withdrawn'
 WHEN da.state='active' AND da.valid_from<=now() AND (da.valid_to IS NULL OR da.valid_to>now())
 AND ((da.terms->>'licenseValidTo')::timestamptz IS NULL OR (da.terms->>'licenseValidTo')::timestamptz>now())
 THEN 'listed' WHEN da.state='draft' THEN 'draft' ELSE 'unavailable' END,
 da.curriculum_listing_withdrawn_at
 FROM distribution_agreements da
 JOIN course_versions cv ON cv.id::text=da.terms->>'courseVersionId' AND da.terms->>'kind'='curriculum_distribution_v1'
 JOIN courses c ON c.id=cv.course_id JOIN prices pr ON pr.id::text=da.terms->>'priceId'
 WHERE da.curriculum_proposed_by IS NOT NULL AND (c.publisher_id=p_organization OR da.distributor_id=p_organization)
 AND (p_after IS NULL OR da.id>p_after)
 ORDER BY da.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_library_actor(uuid,text,uuid),
 becomuna_auth.list_curriculum_marketplace(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.list_acquired_curriculum(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_managed_curriculum_listings(uuid,text,uuid,integer,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_library_actor(uuid,text,uuid),
 becomuna_auth.list_curriculum_marketplace(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.list_acquired_curriculum(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_managed_curriculum_listings(uuid,text,uuid,integer,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-offering-publication-candidate.sql

-- A single implementation owns publication and pins. The compatibility signature
-- delegates with an empty list; omission is not an exact retry of a pinned offering.
CREATE FUNCTION becomuna_auth.publish_offering(
  p_session uuid, p_digest text, p_operation uuid, p_program uuid, p_program_version uuid,
  p_offering uuid, p_offering_version uuid, p_program_title text, p_offering_title text,
  p_description text, p_revision integer, p_credit_eligible boolean, p_course_versions uuid[]
) RETURNS TABLE (
  program_id uuid, program_version_id uuid, offering_id uuid, offering_version_id uuid,
  offering_status text, version_state text, credit_eligible boolean, registration_open boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  operator uuid;
  config jsonb := jsonb_build_object('creditEligible', p_credit_eligible);
  existing_program programs%ROWTYPE;
  existing_version offering_versions%ROWTYPE;
  pins uuid[];
  v_course_version uuid;
  prior boolean;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR p_revision < 1 OR btrim(p_program_title) = '' OR btrim(p_offering_title) = '' OR btrim(p_description) = '' THEN
    RAISE EXCEPTION 'publication payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('program-offering-publication/'||p_offering_version::text,0));
  IF p_offering_version IS NULL OR p_course_versions IS NULL
    OR cardinality(p_course_versions)>100
    OR array_position(p_course_versions,NULL::uuid) IS NOT NULL
    OR (SELECT count(DISTINCT x) FROM unnest(p_course_versions) x)<>cardinality(p_course_versions) THEN
    RAISE EXCEPTION 'invalid offering curriculum' USING ERRCODE='check_violation';
  END IF;
  PERFORM id FROM offering_versions WHERE id=p_offering_version FOR UPDATE;
  prior:=FOUND;
  IF prior THEN
    SELECT coalesce(array_agg(oc.course_version_id ORDER BY oc.position,oc.id),ARRAY[]::uuid[]) INTO pins
    FROM offering_courses oc WHERE oc.offering_version_id=p_offering_version;
    IF pins IS DISTINCT FROM p_course_versions THEN
      RAISE EXCEPTION 'offering curriculum payload conflict' USING ERRCODE='unique_violation';
    END IF;
  ELSE
    FOREACH v_course_version IN ARRAY ARRAY(SELECT x FROM unnest(p_course_versions) x ORDER BY x) LOOP
      PERFORM cv.id FROM course_versions cv JOIN courses c ON c.id=cv.course_id
      WHERE cv.id=v_course_version AND c.publisher_id=operator AND cv.state='published'
        AND EXISTS(SELECT 1 FROM content_manifests m WHERE m.course_version_id=cv.id AND m.published_at<=now())
        AND (SELECT d.decision FROM publication_review_decisions d WHERE d.course_version_id=cv.id ORDER BY d.decided_at DESC,d.id DESC LIMIT 1)='approved'
        AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
          WHERE m.course_version_id=cv.id AND w.effective_at<=now())
      FOR SHARE OF cv;
      IF NOT FOUND THEN RAISE EXCEPTION 'curriculum version unavailable to publisher' USING ERRCODE='check_violation'; END IF;
    END LOOP;
  END IF;
  SELECT * INTO existing_program FROM programs WHERE id = p_program;
  IF NOT FOUND THEN
    INSERT INTO programs (id, publisher_id, title, status)
    VALUES (p_program, operator, p_program_title, 'active');
  ELSIF existing_program.publisher_id <> operator OR existing_program.title <> p_program_title OR existing_program.status <> 'active' THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO program_versions (id, program_id, revision, description, configuration, state, published_at)
  VALUES (p_program_version, p_program, p_revision, p_description, config, 'published', now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM program_versions
    WHERE id = p_program_version AND program_id = p_program AND revision = p_revision
      AND description = p_description AND state = 'published'
      AND configuration = config
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO offerings (id, program_id, title, status)
  VALUES (p_offering, p_program, p_offering_title, 'available')
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM offerings
    WHERE id = p_offering AND program_id = p_program AND title = p_offering_title AND status = 'available'
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT * INTO existing_version FROM offering_versions WHERE id = p_offering_version;
  IF NOT FOUND THEN
    INSERT INTO offering_versions (id, offering_id, program_version_id, revision, configuration, state, published_at)
    VALUES (p_offering_version, p_offering, p_program_version, p_revision, config, 'published', now());
  ELSIF existing_version.offering_id <> p_offering
     OR existing_version.program_version_id <> p_program_version
     OR existing_version.revision <> p_revision
     OR existing_version.state <> 'published'
     OR existing_version.configuration <> config THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF NOT prior THEN
    INSERT INTO offering_courses(id,offering_version_id,course_version_id,required,position)
      SELECT gen_random_uuid(),p_offering_version,x,true,ordinality::integer
      FROM unnest(p_course_versions) WITH ORDINALITY AS ordered(x,ordinality);
  END IF;
  RETURN QUERY
  SELECT p_program, p_program_version, p_offering, p_offering_version,
         'available'::text, 'published'::text, p_credit_eligible, false;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_offering(
  p_session uuid, p_digest text, p_operation uuid, p_program uuid, p_program_version uuid,
  p_offering uuid, p_offering_version uuid, p_program_title text, p_offering_title text,
  p_description text, p_revision integer, p_credit_eligible boolean
) RETURNS TABLE (
  program_id uuid, program_version_id uuid, offering_id uuid, offering_version_id uuid,
  offering_status text, version_state text, credit_eligible boolean, registration_open boolean
)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
  SELECT * FROM becomuna_auth.publish_offering(
    p_session,p_digest,p_operation,p_program,p_program_version,p_offering,p_offering_version,
    p_program_title,p_offering_title,p_description,p_revision,p_credit_eligible,ARRAY[]::uuid[]);
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-offering-pricing-candidate.sql

-- Native Commerce price lifecycle on the existing prices table.
-- No implicit currency, default amount, provider event, or mutation of an accepted amount.
-- Exact retries return the original price with its current effective interval.
CREATE FUNCTION becomuna_auth.require_offering_price_owner(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
    OR NOT EXISTS (
      SELECT 1 FROM offering_versions ov JOIN offerings o ON o.id=ov.offering_id
      JOIN programs p ON p.id=o.program_id JOIN organizations org ON org.id=p.publisher_id
      WHERE ov.id=p_offering_version AND p.publisher_id=p_organization AND org.status='active'
    ) THEN
    RAISE EXCEPTION 'offering price not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
END $fn$;

CREATE FUNCTION becomuna_auth.publish_offering_price(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid,
  p_price uuid,p_amount numeric,p_currency text,p_valid_from timestamptz
) RETURNS TABLE(price_id uuid,offering_version_id uuid,amount numeric,currency text,
  valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE prior prices%ROWTYPE; minor integer;
BEGIN
  PERFORM becomuna_auth.require_offering_price_owner(p_session,p_digest,p_organization,p_offering_version);
  IF p_price IS NULL OR p_amount IS NULL OR p_currency IS NULL
    OR p_amount<0 OR p_amount>=1000000000000::numeric
    OR p_amount::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'invalid price' USING ERRCODE='check_violation';
  END IF;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=p_currency;
  IF minor IS NULL OR minor NOT BETWEEN 0 AND 6 OR p_amount<>round(p_amount,minor) THEN
    RAISE EXCEPTION 'invalid currency or price precision' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('offering-price/'||p_price::text,0));
  SELECT * INTO prior FROM prices p WHERE p.id=p_price FOR UPDATE;
  IF FOUND THEN
    IF prior.offering_version_id IS DISTINCT FROM p_offering_version
      OR prior.amount IS DISTINCT FROM p_amount OR prior.currency IS DISTINCT FROM p_currency
      OR prior.valid_from IS DISTINCT FROM coalesce(p_valid_from,prior.created_at) THEN
      RAISE EXCEPTION 'price payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT prior.id,prior.offering_version_id,prior.amount,prior.currency,prior.valid_from,prior.valid_to;
    RETURN;
  END IF;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=p_offering_version FOR SHARE;
  IF p_valid_from<now() OR NOT EXISTS (
    SELECT 1 FROM offering_versions ov JOIN offerings o ON o.id=ov.offering_id
    JOIN programs p ON p.id=o.program_id JOIN program_versions pv ON pv.id=ov.program_version_id
    WHERE ov.id=p_offering_version AND ov.state='published' AND o.status='available'
      AND p.status='active' AND pv.state='published' AND pv.program_id=p.id
  ) THEN
    RAISE EXCEPTION 'price requires an available published offering and nonpast start' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO prices(id,offering_version_id,amount,currency,valid_from)
    VALUES(p_price,p_offering_version,p_amount,p_currency,coalesce(p_valid_from,now()))
    RETURNING * INTO prior;
  RETURN QUERY SELECT prior.id,prior.offering_version_id,prior.amount,prior.currency,prior.valid_from,prior.valid_to;
END $fn$;

CREATE FUNCTION becomuna_auth.retire_offering_price(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid,p_price uuid,
  p_valid_to timestamptz
) RETURNS TABLE(price_id uuid,offering_version_id uuid,amount numeric,currency text,
  valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE prior prices%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_offering_price_owner(p_session,p_digest,p_organization,p_offering_version);
  PERFORM pg_advisory_xact_lock(hashtextextended('offering-price/'||p_price::text,0));
  SELECT * INTO prior FROM prices p WHERE p.id=p_price AND p.offering_version_id=p_offering_version FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'price not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  IF prior.valid_to IS NOT NULL THEN
    IF p_valid_to IS NOT NULL AND p_valid_to IS DISTINCT FROM prior.valid_to THEN
      RAISE EXCEPTION 'price retirement conflict' USING ERRCODE='unique_violation';
    END IF;
  ELSE
    IF coalesce(p_valid_to,now())<now() OR coalesce(p_valid_to,now())<=prior.valid_from THEN
      RAISE EXCEPTION 'invalid price retirement interval' USING ERRCODE='check_violation';
    END IF;
    UPDATE prices SET valid_to=coalesce(p_valid_to,now()) WHERE id=p_price RETURNING * INTO prior;
  END IF;
  RETURN QUERY SELECT prior.id,prior.offering_version_id,prior.amount,prior.currency,prior.valid_from,prior.valid_to;
END $fn$;

CREATE FUNCTION becomuna_auth.list_offering_prices(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid,p_limit integer,p_after uuid
) RETURNS TABLE(price_id uuid,offering_version_id uuid,amount numeric,currency text,
  valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_offering_price_owner(p_session,p_digest,p_organization,p_offering_version);
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN
    RAISE EXCEPTION 'invalid price page size' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT p.id,p.offering_version_id,p.amount,p.currency,p.valid_from,p.valid_to
    FROM prices p WHERE p.offering_version_id=p_offering_version
    AND (p_after IS NULL OR p.id>p_after) ORDER BY p.id LIMIT p_limit;
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.require_offering_price_owner(uuid,text,uuid,uuid),
  becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz),
  becomuna_auth.retire_offering_price(uuid,text,uuid,uuid,uuid,timestamptz),
  becomuna_auth.list_offering_prices(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.require_offering_price_owner(uuid,text,uuid,uuid),
  becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz),
  becomuna_auth.retire_offering_price(uuid,text,uuid,uuid,uuid,timestamptz),
  becomuna_auth.list_offering_prices(uuid,text,uuid,uuid,integer,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-commercial-terms-candidate.sql


-- Commercial terms belong to the existing revenue-share revision. Affiliation
-- establishes eligible counterparties; it never constitutes acceptance of money terms.
CREATE FUNCTION becomuna_auth.guard_curriculum_revenue_share() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.curriculum_proposed_by IS NOT NULL THEN
      RAISE EXCEPTION 'commercial agreement history is immutable' USING ERRCODE='check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.curriculum_proposed_by IS DISTINCT FROM OLD.curriculum_proposed_by
    OR (OLD.curriculum_proposed_by IS NOT NULL AND
      (ROW(NEW.id,NEW.created_at,NEW.relationship_id,NEW.revision,NEW.terms,NEW.valid_from,NEW.valid_to)
      IS DISTINCT FROM ROW(OLD.id,OLD.created_at,OLD.relationship_id,OLD.revision,OLD.terms,OLD.valid_from,OLD.valid_to)
      OR (OLD.curriculum_decision IS NOT NULL AND ROW(NEW.curriculum_decision,NEW.curriculum_decided_by,NEW.curriculum_decided_at)
      IS DISTINCT FROM ROW(OLD.curriculum_decision,OLD.curriculum_decided_by,OLD.curriculum_decided_at)))) THEN
    RAISE EXCEPTION 'commercial agreement revision is immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER curriculum_revenue_share_history BEFORE UPDATE OR DELETE ON revenue_share_agreements
 FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_curriculum_revenue_share();

CREATE FUNCTION becomuna_auth.propose_curriculum_revenue_share(
 p_session uuid,p_digest text,p_supplier uuid,p_relationship uuid,p_agreement uuid,
 p_share_bps integer,p_valid_to timestamptz
) RETURNS TABLE(agreement_id uuid,relationship_id uuid,revision integer,supplier_share_bps integer,
 decision text,valid_from timestamptz,valid_to timestamptz,decided_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; rel relationships%ROWTYPE; prior revenue_share_agreements%ROWTYPE; next_revision integer;
 desired jsonb; opened timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
 PERFORM becomuna_auth.require_manager(p_supplier);
 IF NOT becomuna_auth.actor_has_organization_permission(p_supplier,'write_finance') THEN
  RAISE EXCEPTION 'commercial terms not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_agreement IS NULL OR p_share_bps IS NULL OR p_share_bps NOT BETWEEN 0 AND 10000 THEN
  RAISE EXCEPTION 'invalid commercial terms' USING ERRCODE='check_violation'; END IF;
 SELECT r.* INTO rel FROM relationships r JOIN entity_refs src ON src.id=r.source_id
 JOIN entity_refs dst ON dst.id=r.target_id AND dst.kind='organization'
 JOIN organizations target ON target.id=dst.organization_id AND target.status='active'
 JOIN organizations source ON source.id=src.organization_id AND source.status='active'
 WHERE r.id=p_relationship AND src.kind='organization' AND src.organization_id=p_supplier
 FOR UPDATE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'relationship not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 desired:=jsonb_build_object('kind','curriculum_revenue_share_v1','basis','net_allocated_payment','supplierShareBps',p_share_bps);
 PERFORM pg_advisory_xact_lock(hashtextextended('commercial-agreement/'||p_agreement::text,0));
 SELECT * INTO prior FROM revenue_share_agreements r WHERE r.id=p_agreement FOR UPDATE;
 IF FOUND THEN
  IF prior.relationship_id IS DISTINCT FROM p_relationship OR prior.terms IS DISTINCT FROM desired
    OR prior.curriculum_proposed_by IS DISTINCT FROM actor_id OR prior.valid_to IS DISTINCT FROM p_valid_to THEN
    RAISE EXCEPTION 'commercial agreement payload conflict' USING ERRCODE='unique_violation'; END IF;
 ELSE
  opened:=clock_timestamp();
  IF rel.state<>'accepted' OR rel.valid_from>opened OR (rel.valid_to IS NOT NULL AND rel.valid_to<=opened)
    OR (p_valid_to IS NOT NULL AND p_valid_to<=opened)
    OR (rel.valid_to IS NOT NULL AND (p_valid_to IS NULL OR p_valid_to>rel.valid_to)) THEN
    RAISE EXCEPTION 'commercial relationship or term unavailable' USING ERRCODE='check_violation'; END IF;
  SELECT coalesce(max(r.revision),0)+1 INTO next_revision FROM revenue_share_agreements r WHERE r.relationship_id=p_relationship;
  INSERT INTO revenue_share_agreements(id,relationship_id,revision,terms,valid_from,valid_to,curriculum_proposed_by)
    VALUES(p_agreement,p_relationship,next_revision,desired,opened,p_valid_to,actor_id) RETURNING * INTO prior;
 END IF;
 RETURN QUERY SELECT prior.id,prior.relationship_id,prior.revision,p_share_bps,coalesce(prior.curriculum_decision,'proposed'),prior.valid_from,prior.valid_to,prior.curriculum_decided_at;
END $fn$;

CREATE FUNCTION becomuna_auth.decide_curriculum_revenue_share(
 p_session uuid,p_digest text,p_organization uuid,p_agreement uuid,p_decision text
) RETURNS TABLE(agreement_id uuid,relationship_id uuid,revision integer,supplier_share_bps integer,
 decision text,valid_from timestamptz,valid_to timestamptz,decided_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; prior revenue_share_agreements%ROWTYPE; rel relationships%ROWTYPE;
 source_org uuid; target_org uuid; decided timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 PERFORM becomuna_auth.require_manager(p_organization);
 IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance') THEN
  RAISE EXCEPTION 'commercial decision not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('accepted','rejected','withdrawn') THEN
  RAISE EXCEPTION 'invalid commercial decision' USING ERRCODE='check_violation'; END IF;
 SELECT r.* INTO prior FROM revenue_share_agreements r WHERE r.id=p_agreement AND r.curriculum_proposed_by IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'commercial agreement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO rel FROM relationships WHERE id=prior.relationship_id FOR UPDATE;
 SELECT organization_id INTO source_org FROM entity_refs WHERE id=rel.source_id AND kind='organization';
 SELECT organization_id INTO target_org FROM entity_refs WHERE id=rel.target_id AND kind='organization';
 IF p_organization IS DISTINCT FROM (CASE WHEN p_decision='withdrawn' THEN source_org ELSE target_org END)
   OR (p_decision<>'withdrawn' AND actor_id=prior.curriculum_proposed_by) THEN
  RAISE EXCEPTION 'commercial decision not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM revenue_share_agreements WHERE id=p_agreement FOR UPDATE;
 IF prior.curriculum_decision IS NOT NULL THEN
  IF prior.curriculum_decision IS DISTINCT FROM p_decision OR prior.curriculum_decided_by IS DISTINCT FROM actor_id THEN
   RAISE EXCEPTION 'commercial decision conflict' USING ERRCODE='unique_violation'; END IF;
 ELSE
  decided:=clock_timestamp();
  IF p_decision='accepted' AND (rel.state<>'accepted' OR rel.valid_from>decided
    OR (rel.valid_to IS NOT NULL AND rel.valid_to<=decided)
    OR (prior.valid_to IS NOT NULL AND prior.valid_to<=decided)
    OR (SELECT count(*) FROM organizations WHERE id IN(source_org,target_org) AND status='active')<>2) THEN
   RAISE EXCEPTION 'commercial agreement unavailable' USING ERRCODE='check_violation'; END IF;
  UPDATE revenue_share_agreements SET curriculum_decision=p_decision,curriculum_decided_by=actor_id,curriculum_decided_at=decided
   WHERE id=p_agreement RETURNING * INTO prior;
 END IF;
 RETURN QUERY SELECT prior.id,prior.relationship_id,prior.revision,(prior.terms->>'supplierShareBps')::integer,prior.curriculum_decision,prior.valid_from,prior.valid_to,prior.curriculum_decided_at;
END $fn$;

CREATE FUNCTION becomuna_auth.list_curriculum_revenue_shares(
 p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid
) RETURNS TABLE(agreement_id uuid,relationship_id uuid,revision integer,supplier_id uuid,distributor_id uuid,
 supplier_share_bps integer,decision text,valid_from timestamptz,valid_to timestamptz,decided_at timestamptz,
 effective boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT (becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
   OR becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
   OR becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')) THEN
  RAISE EXCEPTION 'commercial agreements not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN RAISE EXCEPTION 'invalid page size' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY SELECT a.id,a.relationship_id,a.revision,src.organization_id,dst.organization_id,
  (a.terms->>'supplierShareBps')::integer,coalesce(a.curriculum_decision,'proposed'),a.valid_from,a.valid_to,a.curriculum_decided_at,
  becomuna_auth.curriculum_revenue_share_rate(a.id,src.organization_id,dst.organization_id) IS NOT NULL
 FROM revenue_share_agreements a JOIN relationships r ON r.id=a.relationship_id
 JOIN entity_refs src ON src.id=r.source_id AND src.kind='organization'
 JOIN entity_refs dst ON dst.id=r.target_id AND dst.kind='organization'
 WHERE a.curriculum_proposed_by IS NOT NULL AND p_organization IN(src.organization_id,dst.organization_id)
  AND (p_after IS NULL OR a.id>p_after) ORDER BY a.id LIMIT p_limit;
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_curriculum_revenue_share(),
 becomuna_auth.propose_curriculum_revenue_share(uuid,text,uuid,uuid,uuid,integer,timestamptz),
 becomuna_auth.decide_curriculum_revenue_share(uuid,text,uuid,uuid,text),
 becomuna_auth.list_curriculum_revenue_shares(uuid,text,uuid,integer,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_curriculum_revenue_share(),
 becomuna_auth.propose_curriculum_revenue_share(uuid,text,uuid,uuid,uuid,integer,timestamptz),
 becomuna_auth.decide_curriculum_revenue_share(uuid,text,uuid,uuid,text),
 becomuna_auth.list_curriculum_revenue_shares(uuid,text,uuid,integer,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-payable-review-candidate.sql

-- Partner settlement review uses the existing payable and immutable audit evidence.
-- No provider transfer or paid-state writer is implied by approval.
CREATE FUNCTION becomuna_auth.list_curriculum_supplier_payables(
 p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid
) RETURNS TABLE(payable_id uuid,order_id uuid,payment_id uuid,agreement_id uuid,
 supplier_id uuid,distributor_id uuid,course_version_id uuid,title text,
 currency text,amount numeric,state text,net_collected numeric,expected_amount numeric,
 reconciliation_required boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_organization AND o.status='active')
   OR NOT (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')) THEN
  RAISE EXCEPTION 'supplier earnings not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN RAISE EXCEPTION 'invalid page size' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY
 SELECT pp.id,po.id,pay.id,pp.agreement_id,pp.payee_id,po.seller_organization_id,cv.id,cv.title,
  pp.currency,pp.amount,pp.state,balance.net,round(balance.net*(da.terms->>'supplierShareBps')::integer/10000::numeric,c.minor_units),
  (pp.amount IS DISTINCT FROM round(balance.net*(da.terms->>'supplierShareBps')::integer/10000::numeric,c.minor_units)
    OR balance.net<0 OR balance.net>pl.unit_amount OR balance.positive_count=0
    OR pay.state<>'settled' OR NOT EXISTS(SELECT 1 FROM payment_provider_events e
      WHERE e.payment_id=pay.id AND e.provider=pay.provider AND e.provider_account=pay.provider_account
       AND e.state='applied' AND e.verified_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM refunds rf WHERE rf.payment_id=pay.id AND (rf.state='pending'
      OR (rf.state='settled' AND rf.amount IS DISTINCT FROM
       (SELECT coalesce(sum(x.amount),0) FROM payment_line_allocations x WHERE x.refund_id=rf.id))))
    OR EXISTS(SELECT 1 FROM payment_line_allocations x
      WHERE (x.invoice_line_id=il.id AND x.payment_id<>pay.id)
         OR (x.payment_id=pay.id AND x.invoice_line_id<>il.id)))
 FROM partner_payables pp JOIN payments pay ON pay.id=pp.payment_id AND pay.currency=pp.currency
 JOIN invoices inv ON inv.id=pay.invoice_id AND inv.currency=pp.currency
 JOIN invoice_lines il ON il.invoice_id=inv.id
 JOIN financial_obligations fo ON fo.id=il.obligation_id
 JOIN purchase_order_lines pl ON fo.reference='purchase-line:'||pl.id::text
 JOIN purchase_orders po ON po.id=pl.order_id AND po.seller_organization_id=inv.issuer_id
  AND po.buyer_organization_id=inv.payer_id AND po.currency=pp.currency
 JOIN distribution_agreements da ON da.id=pl.curriculum_distribution_agreement_id
 JOIN course_versions cv ON cv.id=pl.curriculum_course_version_id
 JOIN revenue_share_agreements rsa ON rsa.id=pp.agreement_id
 JOIN relationships rel ON rel.id=rsa.relationship_id
 JOIN entity_refs src ON src.id=rel.source_id AND src.kind='organization' AND src.organization_id=pp.payee_id
 JOIN entity_refs dst ON dst.id=rel.target_id AND dst.kind='organization' AND dst.organization_id=po.seller_organization_id
 JOIN currencies c ON c.code=pp.currency
 CROSS JOIN LATERAL (
  SELECT coalesce(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0) net,
    count(*) FILTER(WHERE x.refund_id IS NULL) positive_count
  FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il.id
 ) balance
 WHERE p_organization IN(pp.payee_id,po.seller_organization_id)
  AND (p_after IS NULL OR pp.id>p_after)
  AND po.state='completed' AND pl.quantity=1
  AND pl.beneficiary_organization_id=po.buyer_organization_id
  AND da.distributor_id=po.seller_organization_id AND da.curriculum_accepted_at<=po.created_at
  AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1','supplierId',pp.payee_id,
    'courseVersionId',cv.id,'revenueShareAgreementId',pp.agreement_id)
  AND rsa.curriculum_decision='accepted'
  AND rsa.terms->'supplierShareBps'=da.terms->'supplierShareBps'
  AND fo.issuer_id=po.seller_organization_id AND fo.payer_organization_id=po.buyer_organization_id
  AND il.price_id=pl.price_id AND il.amount=pl.unit_amount AND il.currency=po.currency
  AND (SELECT count(*) FROM purchase_order_lines q WHERE q.order_id=po.id)=1
  AND (SELECT count(*) FROM invoice_lines q WHERE q.invoice_id=inv.id)=1
  AND EXISTS(SELECT 1 FROM purchase_fulfillments pf JOIN content_licenses cl ON cl.id=pf.content_license_id
    WHERE pf.line_id=pl.id AND pf.state IN('active','refunded') AND cl.course_version_id=cv.id
     AND cl.licensee_id=po.buyer_organization_id
     AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1','orderLineId',pl.id,
       'distributionAgreementId',da.id,'acceptedTerms',da.terms))
 ORDER BY pp.id LIMIT p_limit;
END $fn$;

CREATE FUNCTION becomuna_auth.review_curriculum_supplier_payable(
 p_session uuid,p_digest text,p_organization uuid,p_order uuid,p_payment uuid,p_payable uuid,
 p_action text,p_expected_amount numeric,p_request uuid
) RETURNS TABLE(payable_id uuid,amount numeric,state text,review_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; scope_ref uuid; e record; pp partner_payables%ROWTYPE; prior audit_events%ROWTYPE;
 request_data jsonb; old_data jsonb;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
   OR NOT EXISTS(SELECT 1 FROM purchase_orders o WHERE o.id=p_order AND o.seller_organization_id=p_organization) THEN
  RAISE EXCEPTION 'payable review not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_request IS NULL OR p_action IS NULL OR p_action NOT IN('approve','reconcile')
   OR p_expected_amount IS NULL OR p_expected_amount<0
   OR p_expected_amount::text IN('NaN','Infinity','-Infinity') THEN
  RAISE EXCEPTION 'invalid payable review' USING ERRCODE='check_violation'; END IF;
 scope_ref:=becomuna_auth.resolve_scope_ref(p_organization,'organization',p_organization);
 request_data:=jsonb_build_object('orderId',p_order,'paymentId',p_payment,'payableId',p_payable,
   'action',p_action,'expectedAmount',p_expected_amount);
 PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-payable-review/'||p_request::text,0));
 SELECT * INTO prior FROM audit_events a WHERE a.id=p_request;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM actor_id OR prior.scope_id IS DISTINCT FROM scope_ref
    OR prior.object_type<>'partner_payable' OR prior.object_id IS DISTINCT FROM p_payable
    OR prior.action<>'curriculum_payable.'||p_action
    OR prior.details->'request' IS DISTINCT FROM request_data THEN
   RAISE EXCEPTION 'payable review payload conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN QUERY SELECT p_payable,(prior.details->'result'->>'amount')::numeric,prior.details->'result'->>'state',prior.id;
  RETURN;
 END IF;
 -- Same order -> invoice -> payment lock order as the refund and accrual commands.
 SELECT * INTO STRICT e FROM becomuna_auth.curriculum_supplier_earnings(p_session,p_digest,p_order,p_payment);
 SELECT * INTO pp FROM partner_payables q WHERE q.id=p_payable AND q.agreement_id=e.agreement_id
   AND q.payment_id=p_payment AND q.payee_id=e.supplier_id AND q.currency=e.currency FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payable review not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF (SELECT count(*) FROM partner_payables q WHERE q.agreement_id=e.agreement_id AND q.payment_id=p_payment AND q.payee_id=e.supplier_id)<>1
    OR e.earned IS DISTINCT FROM p_expected_amount THEN
  RAISE EXCEPTION 'payable amount or lineage changed; refresh review' USING ERRCODE='check_violation'; END IF;
 old_data:=jsonb_build_object('amount',pp.amount,'state',pp.state);
 IF p_action='approve' THEN
  IF pp.state<>'pending' OR pp.amount IS DISTINCT FROM e.earned OR pp.amount<=0 THEN
   RAISE EXCEPTION 'payable must be pending and reconciled before approval' USING ERRCODE='check_violation'; END IF;
  UPDATE partner_payables SET state='approved' WHERE id=pp.id RETURNING * INTO pp;
 ELSE
  -- Explicit correction of an unpaid approval after a verified refund. A paid
  -- payable needs a separate recovery/credit workflow; never erase settlement.
  IF pp.state<>'approved' OR pp.amount<=e.earned THEN
   RAISE EXCEPTION 'only an unpaid reduced approval can be reconciled' USING ERRCODE='check_violation'; END IF;
  UPDATE partner_payables SET amount=e.earned,state=CASE WHEN e.earned=0 THEN 'cancelled' ELSE 'pending' END
    WHERE id=pp.id RETURNING * INTO pp;
 END IF;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(p_request,actor_id,scope_ref,'curriculum_payable.'||p_action,'partner_payable',pp.id,clock_timestamp(),
   jsonb_build_object('request',request_data,'previous',old_data,'result',jsonb_build_object('amount',pp.amount,'state',pp.state)),p_session);
 RETURN QUERY SELECT pp.id,pp.amount,pp.state,p_request;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.list_curriculum_supplier_payables(uuid,text,uuid,integer,uuid),
 becomuna_auth.review_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid,uuid,text,numeric,uuid) FROM PUBLIC,becomuna_app;
DO $curriculum_acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.list_curriculum_supplier_payables(uuid,text,uuid,integer,uuid),
 becomuna_auth.review_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid,uuid,text,numeric,uuid) FROM becomuna_api_runtime;
  END IF;
END $curriculum_acl$;


-- curriculum-local-delivery-candidate.sql

-- Separate commercial licensing from local instructional delivery; no new API.
-- Ordinary offerings keep their existing operating-authorization contract.
CREATE OR REPLACE FUNCTION becomuna_auth.deploy_offering(
  p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid, p_deployment uuid,
  p_authorization uuid, p_name text, p_starts timestamptz, p_ends timestamptz
) RETURNS TABLE (
  deployment_id uuid, deployment_state text, offering_version_id uuid,
  authorization_id uuid, authorization_state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row offering_versions%ROWTYPE;
  offering_row offerings%ROWTYPE;
  existing deployments%ROWTYPE;
  auth_row operating_authorizations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF btrim(p_name) = '' OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'deployment payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  -- Serialize against the existing commercial proposal's offering-version lock.
  SELECT * INTO version_row FROM offering_versions WHERE id = p_offering_version FOR UPDATE;
  SELECT * INTO offering_row FROM offerings WHERE id = version_row.offering_id;
  IF version_row.state <> 'published' OR offering_row.status <> 'available' THEN
    RAISE EXCEPTION 'offering is not published' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM distribution_agreements da
      WHERE da.offering_version_id=p_offering_version AND da.curriculum_proposed_by IS NOT NULL
        AND da.terms @> '{"kind":"curriculum_distribution_v1"}') THEN
    RAISE EXCEPTION 'curriculum license offering cannot be deployed as a delivery offering'
      USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO auth_row FROM operating_authorizations WHERE id = p_authorization FOR UPDATE;
  IF auth_row.id IS NULL OR auth_row.operation_id <> p_operation
     OR auth_row.state <> 'approved' OR auth_row.kind NOT IN ('program', 'institutional')
     OR auth_row.valid_from > now()
     OR (auth_row.valid_to IS NOT NULL AND auth_row.valid_to <= now()) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF auth_row.qualification_decision_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM qualification_decisions decision
    WHERE decision.id = auth_row.qualification_decision_id
      AND decision.is_current AND decision.decision = 'approved'
      AND (decision.valid_to IS NULL OR decision.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM deployments WHERE id = p_deployment;
  IF NOT FOUND THEN
    IF auth_row.deployment_id IS NOT NULL THEN
      RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at)
    VALUES (p_deployment, p_operation, p_offering_version, p_name, 'active', p_starts, p_ends);
    UPDATE operating_authorizations SET deployment_id = p_deployment WHERE id = auth_row.id;
  ELSIF existing.operation_id <> p_operation OR existing.offering_version_id <> p_offering_version
     OR existing.name <> p_name OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends
     OR auth_row.deployment_id IS DISTINCT FROM p_deployment THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_deployment, 'active'::text, p_offering_version, p_authorization, 'approved'::text;
END $$;


-- Proposed exact activation grants: apply only with the coordinated migration.
-- The runtime login receives authority through SET LOCAL ROLE becomuna_app.
GRANT EXECUTE ON FUNCTION becomuna_auth.list_curriculum_marketplace(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.list_acquired_curriculum(uuid,text,uuid,integer,uuid),
  becomuna_auth.list_managed_curriculum_listings(uuid,text,uuid,integer,uuid),
  becomuna_auth.grant_curriculum_distribution_right(uuid,text,uuid,uuid,uuid,uuid,timestamptz),
  becomuna_auth.revoke_curriculum_distribution_right(uuid,text,uuid,uuid),
  becomuna_auth.propose_curriculum_distribution(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,uuid),
  becomuna_auth.accept_curriculum_distribution(uuid,text,uuid),
  becomuna_auth.withdraw_curriculum_listing(uuid,text,uuid,uuid),
  becomuna_auth.submit_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.accrue_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid),
  becomuna_auth.list_curriculum_supplier_payables(uuid,text,uuid,integer,uuid),
  becomuna_auth.review_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid,uuid,text,numeric,uuid),
  becomuna_auth.propose_curriculum_revenue_share(uuid,text,uuid,uuid,uuid,integer,timestamptz),
  becomuna_auth.decide_curriculum_revenue_share(uuid,text,uuid,uuid,text),
  becomuna_auth.list_curriculum_revenue_shares(uuid,text,uuid,integer,uuid),
  becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]),
  becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz),
  becomuna_auth.retire_offering_price(uuid,text,uuid,uuid,uuid,timestamptz),
  becomuna_auth.list_offering_prices(uuid,text,uuid,uuid,integer,uuid)
  TO becomuna_app;

