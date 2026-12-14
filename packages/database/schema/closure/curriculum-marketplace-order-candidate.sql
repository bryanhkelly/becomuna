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
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_revenue_share_rate(uuid,uuid,uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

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
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_curriculum_listing(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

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
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_offer_eligible(uuid,uuid,uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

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
