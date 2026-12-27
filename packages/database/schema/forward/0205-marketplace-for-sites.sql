-- 0205: the Marketplace for site leaders.
--
-- The Marketplace answered only to roles over the whole organization, so the
-- leader of a school with one site could not use it. A site leader may now
-- browse, see what the organization holds and order for it. Licenses still
-- belong to the organization. The leader of an organization's only active site
-- may also sell; when a second site opens, selling returns to roles over the
-- whole organization. Invoicing, paying and fulfilling an order still need
-- finance permission. The curriculum library and program authoring keep their
-- own rule, require_curriculum_record_workspace, unchanged.

-- The actor manages an active site of this organization.
CREATE FUNCTION becomuna_auth.actor_leads_site_of(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions permission ON permission.id = rp.permission_id
    JOIN entity_refs scope ON scope.id = ra.scope_id AND scope.kind = 'site'
    JOIN sites site ON site.id = scope.site_id
    WHERE ra.person_id = becomuna_auth.actor() AND permission.code = 'manage_organization'
      AND ra.revoked_at IS NULL AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND site.owner_id = p_organization AND site.status = 'active'
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_sells_curriculum(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
    OR (becomuna_auth.actor_leads_site_of(p_organization)
      AND (SELECT count(*) FROM sites WHERE owner_id = p_organization AND status = 'active') = 1)
$$;

-- A role over the organization still needs its organization-wide workspace; a
-- site leader works from the site.
CREATE FUNCTION becomuna_auth.require_marketplace_workspace(p_organization uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
BEGIN
  IF selected IS NOT NULL AND (selected IS DISTINCT FROM p_organization::text
    OR (current_setting('becomuna.workspace_organization_wide', true) IS DISTINCT FROM 'true'
      AND NOT becomuna_auth.actor_leads_site_of(p_organization))) THEN
    RAISE EXCEPTION 'record outside organization workspace' USING ERRCODE='insufficient_privilege';
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.require_curriculum_seller(p_organization uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_sells_curriculum(p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.require_marketplace_actor(p_session uuid, p_digest text, p_organization uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor_leads_site_of(p_organization) THEN
    PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
    PERFORM becomuna_auth.require_marketplace_workspace(p_organization);
    IF NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization AND o.status = 'active') THEN
      RAISE EXCEPTION 'curriculum organization not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
  ELSE
    PERFORM becomuna_auth.require_curriculum_library_actor(p_session, p_digest, p_organization);
  END IF;
END $$;

-- What the Marketplace offers the signed-in person, so a page never guesses.
CREATE FUNCTION becomuna_auth.my_marketplace_access(p_organization uuid)
RETURNS TABLE (can_browse boolean, can_order boolean, can_sell boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH facts AS (
    SELECT becomuna_auth.actor_leads_site_of(p_organization) AS leads,
      becomuna_auth.actor_sells_curriculum(p_organization) AS sells,
      becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance') AS pays,
      becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance') AS reads,
      becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog') AS authors,
      nullif(current_setting('becomuna.workspace_organization_id', true), '') AS selected,
      coalesce(current_setting('becomuna.workspace_organization_wide', true), '') = 'true' AS wide
  ), usable AS (
    SELECT facts.*, (selected IS NULL OR (selected = p_organization::text AND (wide OR leads)))
      AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization AND o.status = 'active') AS works_here
    FROM facts
  )
  SELECT works_here AND (leads OR sells OR pays OR reads OR authors),
    works_here AND (leads OR pays),
    works_here AND (sells OR authors OR pays OR reads)
  FROM usable
$$;

-- The functions below keep their signatures and bodies; only the check of who
-- may call them changes.

CREATE OR REPLACE FUNCTION becomuna_auth.list_curriculum_marketplace(p_session uuid, p_digest text, p_buyer uuid, p_search text, p_limit integer, p_after uuid)
 RETURNS TABLE(listing_id uuid, course_id uuid, course_version_id uuid, title text, revision integer, supplier_id uuid, supplier_name text, distributor_id uuid, distributor_name text, price_id uuid, currency text, unit_amount numeric, license_valid_to timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_marketplace_actor(p_session,p_digest,p_buyer);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_acquired_curriculum(p_session uuid, p_digest text, p_organization uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(license_id uuid, course_id uuid, course_version_id uuid, title text, revision integer, supplier_id uuid, supplier_name text, order_id uuid, listing_id uuid, license_status text, fulfillment_state text, valid_from timestamp with time zone, valid_to timestamp with time zone, license_effective boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_marketplace_actor(p_session,p_digest,p_organization);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_managed_curriculum_listings(p_session uuid, p_digest text, p_organization uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(listing_id uuid, course_version_id uuid, title text, revision integer, supplier_id uuid, distributor_id uuid, price_id uuid, currency text, unit_amount numeric, agreement_state text, listing_state text, withdrawn_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
BEGIN
 PERFORM becomuna_auth.require_marketplace_actor(p_session,p_digest,p_organization);
 IF NOT (becomuna_auth.actor_sells_curriculum(p_organization)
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_curriculum_revenue_shares(p_session uuid, p_digest text, p_organization uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(agreement_id uuid, relationship_id uuid, revision integer, supplier_id uuid, distributor_id uuid, supplier_share_bps integer, decision text, valid_from timestamp with time zone, valid_to timestamp with time zone, decided_at timestamp with time zone, effective boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_marketplace_workspace(p_organization);
 IF NOT (becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
   OR becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
   OR becomuna_auth.actor_sells_curriculum(p_organization)) THEN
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.propose_curriculum_distribution(p_session uuid, p_digest text, p_supplier uuid, p_distributor uuid, p_course_version uuid, p_offering_version uuid, p_price uuid, p_agreement uuid, p_mandate_end timestamp with time zone, p_license_end timestamp with time zone, p_revenue_agreement uuid)
 RETURNS TABLE(agreement_id uuid, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  da distribution_agreements%ROWTYPE;
  pr prices%ROWTYPE; terms_new jsonb; share_bps integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_marketplace_workspace(p_supplier);
  PERFORM becomuna_auth.require_curriculum_seller(p_supplier);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_curriculum_distribution(p_session uuid, p_digest text, p_agreement uuid)
 RETURNS TABLE(agreement_id uuid, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  actor_id uuid; da distribution_agreements%ROWTYPE; supplier uuid; pr prices%ROWTYPE; share_agreement uuid; share_bps integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement;
  IF NOT FOUND OR da.curriculum_proposed_by IS NULL THEN
    RAISE EXCEPTION 'mandate not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_marketplace_workspace(da.distributor_id);
  PERFORM becomuna_auth.require_curriculum_seller(da.distributor_id);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_curriculum_listing(p_session uuid, p_digest text, p_organization uuid, p_agreement uuid)
 RETURNS TABLE(agreement_id uuid, listing_state text, withdrawn_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE actor_id uuid; da distribution_agreements%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_marketplace_workspace(p_organization);
 PERFORM becomuna_auth.require_curriculum_seller(p_organization);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.grant_curriculum_distribution_right(p_session uuid, p_digest text, p_supplier uuid, p_distributor uuid, p_asset uuid, p_grant uuid, p_valid_to timestamp with time zone)
 RETURNS TABLE(grant_id uuid, asset_id uuid, grantee_id uuid, valid_to timestamp with time zone, revoked_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE a assets%ROWTYPE; g asset_rights_grants%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_marketplace_workspace(p_supplier);
 PERFORM becomuna_auth.require_curriculum_seller(p_supplier);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_curriculum_distribution_right(p_session uuid, p_digest text, p_supplier uuid, p_grant uuid)
 RETURNS TABLE(grant_id uuid, asset_id uuid, grantee_id uuid, valid_to timestamp with time zone, revoked_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE actor_id uuid; g asset_rights_grants%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_marketplace_workspace(p_supplier);
 PERFORM becomuna_auth.require_curriculum_seller(p_supplier);
 -- Match the asset owner, not the grantee or any purchasing institution.
 PERFORM a.id FROM assets a JOIN asset_rights_grants r ON r.asset_id=a.id
 WHERE r.id=p_grant AND a.owner_id=p_supplier AND r.purpose='distribution' FOR UPDATE OF a;
 IF NOT FOUND THEN RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO STRICT g FROM asset_rights_grants WHERE id=p_grant FOR UPDATE;
 IF g.revoked_at IS NULL THEN
  UPDATE asset_rights_grants SET revoked_at=now(),revoked_by=actor_id WHERE id=g.id RETURNING * INTO g;
 END IF;
 RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_curriculum_purchase(p_session uuid, p_digest text, p_buyer uuid, p_agreement uuid, p_price uuid, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, course_version_id uuid, price_id uuid, currency text, unit_amount numeric, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  actor_id uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
  da distribution_agreements%ROWTYPE; pr prices%ROWTYPE; cv uuid;
BEGIN
  PERFORM becomuna_auth.require_marketplace_workspace(p_buyer);
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  -- The license is the organization's. Its finance role or a site leader orders.
  IF NOT (becomuna_auth.actor_has_organization_permission(p_buyer,'write_finance')
    OR becomuna_auth.actor_leads_site_of(p_buyer)) THEN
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_curriculum_purchases(p_session uuid, p_digest text, p_organization uuid, p_order uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(order_id uuid, created_at timestamp with time zone, buyer_organization_id uuid, seller_organization_id uuid, order_state text, line_id uuid, line_state text, course_version_id uuid, listing_id uuid, title text, supplier_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, listing_withdrawn_at timestamp with time zone, obligation_id uuid, obligation_state text, invoice_id uuid, invoice_line_id uuid, invoice_state text, invoice_line_state text, gross_allocated numeric, refunded numeric, net_allocated numeric, invoice_outstanding numeric, fulfillment_id uuid, fulfillment_state text, license_id uuid, license_status text, valid_from timestamp with time zone, valid_to timestamp with time zone, license_effective boolean, payment_ready boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE item record;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_marketplace_workspace(p_organization);
 IF NOT EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_organization AND o.status='active')
   OR NOT (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
     OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
     OR becomuna_auth.actor_leads_site_of(p_organization)) THEN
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
   WHERE (po.buyer_organization_id=p_organization::uuid
     -- What the organization sold is for finance and those who sell.
     OR (po.seller_organization_id=p_organization::uuid AND (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
       OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
       OR becomuna_auth.actor_sells_curriculum(p_organization))))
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
END $function$;

REVOKE ALL ON FUNCTION becomuna_auth.actor_leads_site_of(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_marketplace_workspace(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_seller(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_marketplace_actor(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_marketplace_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_marketplace_access(uuid) TO becomuna_app;
