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
 ORDER BY da.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100);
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
 ORDER BY cl.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100);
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
 ORDER BY da.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_library_actor(uuid,text,uuid),
 becomuna_auth.list_curriculum_marketplace(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.list_acquired_curriculum(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_managed_curriculum_listings(uuid,text,uuid,integer,uuid)
 FROM PUBLIC,becomuna_app,becomuna_api_runtime;
