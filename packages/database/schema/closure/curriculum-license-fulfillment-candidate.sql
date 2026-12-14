-- Unallocated candidate for issue #134 / AR-13. Requires the preceding
-- curriculum-purchase-preconditions-candidate.sql. NOT a registered migration.
-- Proposed narrow contract: an order for one published course grants the buyer
-- organization instructional use under an explicitly accepted supplier mandate.
-- The model/terms vocabulary and authorized submission/acceptance writers require
-- WS-00/commerce owner approval. Do not infer rights from existing agreements.
-- No public or runtime EXECUTE grant; no production endpoint activation.

-- One immutable supplier-authorized product agreement, not a new organization
-- relationship for every SKU/price. Legacy deployment agreements remain unchanged.
ALTER TABLE distribution_agreements
  ADD COLUMN curriculum_proposed_by uuid REFERENCES persons(id),
  ADD COLUMN curriculum_accepted_by uuid REFERENCES persons(id),
  ADD COLUMN curriculum_accepted_at timestamptz,
  ADD CONSTRAINT curriculum_agreement_acceptance_complete CHECK (
    (curriculum_accepted_by IS NULL) = (curriculum_accepted_at IS NULL)
    AND (curriculum_accepted_by IS NULL OR curriculum_proposed_by IS NOT NULL)
    AND (curriculum_proposed_by IS NULL OR
      ((state='draft' AND curriculum_accepted_by IS NULL)
       OR (state='active' AND curriculum_accepted_by IS NOT NULL)
       OR state IN ('expired','terminated')))
    AND (curriculum_accepted_at IS NULL OR curriculum_accepted_at>=created_at)
  );

ALTER TABLE distribution_agreements
  ADD COLUMN curriculum_listing_withdrawn_at timestamptz,
  ADD COLUMN curriculum_listing_withdrawn_by uuid REFERENCES persons(id),
  ADD CONSTRAINT curriculum_listing_withdrawal_complete CHECK (
    (curriculum_listing_withdrawn_at IS NULL) = (curriculum_listing_withdrawn_by IS NULL)
    AND (curriculum_listing_withdrawn_at IS NULL OR
      (curriculum_proposed_by IS NOT NULL AND curriculum_accepted_at IS NOT NULL
       AND curriculum_listing_withdrawn_at>=curriculum_accepted_at))
  );

ALTER TABLE purchase_order_lines
  ADD COLUMN curriculum_course_version_id uuid REFERENCES course_versions(id),
  ADD COLUMN curriculum_distribution_agreement_id uuid REFERENCES distribution_agreements(id),
  ADD CONSTRAINT purchase_line_curriculum_pin_complete CHECK (
    num_nonnulls(curriculum_course_version_id,curriculum_distribution_agreement_id) IN (0,2)
  ),
  ADD CONSTRAINT purchase_line_curriculum_pin_scope CHECK (
    curriculum_course_version_id IS NULL OR (
      requested_deployment_id IS NULL AND quantity=1
      AND beneficiary_organization_id IS NOT NULL AND beneficiary_person_id IS NULL
    )
  );

ALTER TABLE revenue_share_agreements
  ADD COLUMN curriculum_proposed_by uuid REFERENCES persons(id),
  ADD COLUMN curriculum_decided_by uuid REFERENCES persons(id),
  ADD COLUMN curriculum_decided_at timestamptz,
  ADD COLUMN curriculum_decision text,
  ADD CONSTRAINT curriculum_revenue_share_decision_complete CHECK ((curriculum_proposed_by IS NULL AND curriculum_decided_by IS NULL AND curriculum_decided_at IS NULL AND curriculum_decision IS NULL AND (terms->>'kind') IS DISTINCT FROM 'curriculum_revenue_share_v1') OR (curriculum_proposed_by IS NOT NULL AND (terms->>'kind') IS NOT DISTINCT FROM 'curriculum_revenue_share_v1' AND ((curriculum_decided_by IS NULL AND curriculum_decided_at IS NULL AND curriculum_decision IS NULL) OR (curriculum_decided_by IS NOT NULL AND curriculum_decided_at IS NOT NULL AND curriculum_decided_at >= created_at AND curriculum_decision IS NOT NULL AND curriculum_decision IN ('accepted','rejected','withdrawn')))));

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
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_delegated_asset_right(uuid,uuid,uuid,text) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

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
