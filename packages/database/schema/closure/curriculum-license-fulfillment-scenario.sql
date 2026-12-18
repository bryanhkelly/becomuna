-- Disposable combined candidate scenario. Requires preconditions, fulfillment,
-- marketplace-order and commerce candidates, in that order. Native Files, curriculum,
-- commercial relationship, offering, price and distribution lifecycle commands create
-- the records. Synthetic external provider evidence is used only at the SQL boundary.
-- Initial identity/authority and later deployment/class setup remain regression scaffolding.
-- Candidate commands remain owner-only outside this transaction. Exact proposed
-- API EXECUTE grants are temporary by default. In activation rehearsal mode
-- the installed migration ACL is required and no test grants are issued.
-- All scenario data and any temporary grants roll back.
-- All API command and projection calls use becomuna_app; owner setup/readback only.
BEGIN;
DO $scenario$
DECLARE
  supplier uuid:=gen_random_uuid(); distributor uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); paid_buyer uuid:=gen_random_uuid();
  seller_actor uuid:=gen_random_uuid(); supplier_actor uuid:=gen_random_uuid();
  acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid();
  token text:=repeat('b',64); role_id_new uuid:=gen_random_uuid(); permission_id_new uuid;
  src uuid:=gen_random_uuid(); dst uuid:=gen_random_uuid(); da uuid:=gen_random_uuid();
  prog uuid:=gen_random_uuid(); pv uuid:=gen_random_uuid(); offer uuid:=gen_random_uuid();
  ov uuid:=gen_random_uuid(); course uuid:=gen_random_uuid(); cv uuid:=gen_random_uuid();
  unit_id_new uuid:=gen_random_uuid(); lesson_id_new uuid:=gen_random_uuid(); activity_id_new uuid:=gen_random_uuid();
  price_free uuid:=gen_random_uuid(); price_paid uuid:=gen_random_uuid();
  free_order uuid:=gen_random_uuid(); free_line uuid:=gen_random_uuid();
  paid_order uuid:=gen_random_uuid(); paid_line uuid:=gen_random_uuid();
  license uuid:=gen_random_uuid(); fulfillment uuid:=gen_random_uuid(); request uuid:=gen_random_uuid();
  obligation uuid:=gen_random_uuid(); invoice uuid:=gen_random_uuid();
  invoice_line uuid:=gen_random_uuid(); payment uuid:=gen_random_uuid(); refund uuid:=gen_random_uuid();
  allocation uuid:=gen_random_uuid(); allocation_request uuid:=gen_random_uuid();
  paid_license uuid:=gen_random_uuid(); paid_fulfillment uuid:=gen_random_uuid(); paid_request uuid:=gen_random_uuid();
  buyer_actor uuid:=gen_random_uuid(); paid_buyer_actor uuid:=gen_random_uuid();
  buyer_ref uuid:=gen_random_uuid(); paid_buyer_ref uuid:=gen_random_uuid();
  supplier_sess uuid:=gen_random_uuid(); buyer_sess uuid:=gen_random_uuid(); paid_buyer_sess uuid:=gen_random_uuid();
  actor_row record; manager_permission uuid; manager_role uuid:=gen_random_uuid();
  paid_da uuid:=gen_random_uuid();
  rev_rel uuid:=gen_random_uuid(); rev_agreement uuid:=gen_random_uuid(); payable uuid:=gen_random_uuid();
  rejected_share uuid:=gen_random_uuid(); withdrawn_share uuid:=gen_random_uuid();
  approve_request uuid:=gen_random_uuid(); correction_request uuid:=gen_random_uuid();
  order_request uuid:=gen_random_uuid(); paid_order_request uuid:=gen_random_uuid();
  mandate_end timestamptz:=now()+interval '30 days';
  buyer_op uuid:=gen_random_uuid(); paid_op uuid:=gen_random_uuid(); seller_op uuid:=gen_random_uuid(); supplier_op uuid:=gen_random_uuid();
  buyer_dep uuid:=gen_random_uuid(); paid_dep uuid:=gen_random_uuid(); seller_dep uuid:=gen_random_uuid(); supplier_dep uuid:=gen_random_uuid();
  buyer_delivery_version uuid:=gen_random_uuid(); paid_delivery_version uuid:=gen_random_uuid();
  seller_delivery_version uuid:=gen_random_uuid(); supplier_delivery_version uuid:=gen_random_uuid();
  buyer_placement uuid:=gen_random_uuid(); paid_placement uuid:=gen_random_uuid();
  buyer_class uuid:=gen_random_uuid(); second_class uuid:=gen_random_uuid(); paid_class uuid:=gen_random_uuid(); seller_class uuid:=gen_random_uuid(); supplier_class uuid:=gen_random_uuid();
  buyer_adoption uuid:=gen_random_uuid(); buyer_link uuid:=gen_random_uuid(); second_link uuid:=gen_random_uuid(); paid_adoption uuid:=gen_random_uuid(); paid_link uuid:=gen_random_uuid();
  untrusted_license uuid:=gen_random_uuid();
  asset_new uuid:=gen_random_uuid(); manifest_new uuid:=gen_random_uuid(); owner_grant uuid:=gen_random_uuid(); dist_grant uuid:=gen_random_uuid();
  buyer_enrollment uuid:=gen_random_uuid(); paid_enrollment uuid:=gen_random_uuid(); asset_digest text:=repeat('f',64);
  partial_refund uuid:=gen_random_uuid(); final_refund uuid:=gen_random_uuid();
  partial_allocation uuid:=gen_random_uuid(); final_allocation uuid:=gen_random_uuid();
  partial_request uuid:=gen_random_uuid(); final_request uuid:=gen_random_uuid();
  catalog_permission uuid; catalog_role uuid:=gen_random_uuid();
  license_end timestamptz:=now()+interval '10 days'; result record;
  paid_study uuid:=gen_random_uuid(); paid_client uuid:=gen_random_uuid();
  paid_event uuid:=gen_random_uuid(); paid_completion uuid:=gen_random_uuid();
  paid_event_at timestamptz;
  activation_rehearsal boolean:=coalesce(current_setting('becomuna.curriculum_activation_rehearsal',true),'')='on';
  -- 0131 installs the purchase readback; assert it wherever it is registered.
  readback_rehearsal boolean:=to_regprocedure('becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid)') IS NOT NULL;
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'curriculum fulfillment scenario requires disposable database';
  END IF;
  IF activation_rehearsal THEN
    IF NOT has_function_privilege('becomuna_app',
        'becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid)','EXECUTE') THEN
      RAISE EXCEPTION 'installed curriculum command grant missing';
    END IF;
  ELSE
    IF has_function_privilege('becomuna_app',
        'becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid)','EXECUTE')
      OR (to_regrole('becomuna_api_runtime') IS NOT NULL AND
        has_function_privilege(to_regrole('becomuna_api_runtime'),
        'becomuna_auth.fulfill_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid)','EXECUTE')) THEN
      RAISE EXCEPTION 'unaccepted command is exposed to runtime';
    END IF;
  END IF;
  -- Exact proposed API ACL, not a blanket schema or table grant.
  IF NOT activation_rehearsal THEN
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
      becomuna_auth.review_curriculum_supplier_payable(uuid,text,uuid,uuid,uuid,uuid,text,numeric,uuid)
      TO becomuna_app;
  END IF;
  IF has_function_privilege('becomuna_app','becomuna_auth.curriculum_offer_eligible(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.curriculum_delegated_asset_right(uuid,uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.require_curriculum_record_workspace(uuid)','EXECUTE')
    OR has_table_privilege('becomuna_app','public.distribution_agreements','INSERT')
    OR has_table_privilege('becomuna_app','public.asset_rights_grants','UPDATE') THEN
    RAISE EXCEPTION 'candidate activation exposed private implementation';
  END IF;
  INSERT INTO organizations(id,name,status) VALUES
    (supplier,'Synthetic supplier','active'),(distributor,'Synthetic distributor','active'),(buyer,'Synthetic buyer','active'),(paid_buyer,'Synthetic paid buyer','active');
  INSERT INTO persons(id,given_name,family_name,status) VALUES
    (supplier_actor,'Supplier','Fixture','active'),(seller_actor,'Finance','Fixture','active'),
    (buyer_actor,'Buyer','Fixture','active'),(paid_buyer_actor,'Paid buyer','Fixture','active');
  INSERT INTO entity_refs(id,organization_id,kind) VALUES(src,supplier,'organization'),(dst,distributor,'organization'),(buyer_ref,buyer,'organization'),(paid_buyer_ref,paid_buyer,'organization');
  INSERT INTO roles(id,code,name) VALUES(role_id_new,'curriculum_fixture_'||role_id_new::text,'Fixture finance');
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_finance') ON CONFLICT(code) DO NOTHING;
  SELECT id INTO permission_id_new FROM permissions WHERE code='write_finance';
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_id_new,permission_id_new);
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
    VALUES(gen_random_uuid(),seller_actor,role_id_new,dst,now()-interval '1 hour'),
          (gen_random_uuid(),supplier_actor,role_id_new,src,now()-interval '1 hour');
  INSERT INTO roles(id,code,name) VALUES(manager_role,'curriculum_manager_'||manager_role::text,'Fixture manager');
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'manage_organization') ON CONFLICT(code) DO NOTHING;
  SELECT id INTO manager_permission FROM permissions WHERE code='manage_organization';
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),manager_role,manager_permission);
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
    (gen_random_uuid(),supplier_actor,manager_role,src,now()-interval '1 hour'),
    (gen_random_uuid(),seller_actor,manager_role,dst,now()-interval '1 hour'),
    (gen_random_uuid(),buyer_actor,manager_role,buyer_ref,now()-interval '1 hour'),
    (gen_random_uuid(),paid_buyer_actor,manager_role,paid_buyer_ref,now()-interval '1 hour'),
    (gen_random_uuid(),buyer_actor,role_id_new,buyer_ref,now()-interval '1 hour'),
    (gen_random_uuid(),paid_buyer_actor,role_id_new,paid_buyer_ref,now()-interval '1 hour');
  FOR actor_row IN SELECT * FROM (VALUES
      (seller_actor,sess,token),
      (supplier_actor,supplier_sess,repeat('c',64)),
      (buyer_actor,buyer_sess,repeat('d',64)),
      (paid_buyer_actor,paid_buyer_sess,repeat('e',64))
    ) AS f(person_id,session_id,digest)
  LOOP
    acct:=gen_random_uuid(); self_grant:=gen_random_uuid();
    INSERT INTO accounts(id,status) VALUES(acct,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self_grant,acct,actor_row.person_id,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(actor_row.session_id,acct,actor_row.digest,now()+interval '1 hour',actor_row.person_id,self_grant,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),actor_row.session_id,acct,actor_row.person_id,self_grant,'self','self',now()-interval '1 minute');
  END LOOP;

  -- Native affiliation and bilateral compensation lifecycle, no inserted commercial records.
  IF NOT activation_rehearsal THEN
    GRANT EXECUTE ON FUNCTION becomuna_auth.propose_curriculum_revenue_share(uuid,text,uuid,uuid,uuid,integer,timestamptz),
      becomuna_auth.decide_curriculum_revenue_share(uuid,text,uuid,uuid,text),
      becomuna_auth.list_curriculum_revenue_shares(uuid,text,uuid,integer,uuid) TO becomuna_app;
  END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM becomuna_auth.propose_affiliation(supplier_sess,repeat('c',64),rev_rel,'affiliated_with',supplier,'organization',distributor);
  BEGIN
    PERFORM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,rev_agreement,7000,NULL);
    RAISE EXCEPTION 'unaccepted relationship used for compensation';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM becomuna_auth.accept_affiliation(sess,token,rev_rel);
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  BEGIN
    PERFORM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,rev_agreement,10001,NULL);
    RAISE EXCEPTION 'invalid compensation accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT * INTO result FROM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,rev_agreement,7000,NULL);
  IF result.decision<>'proposed' OR result.revision<>1 OR result.decided_at IS NOT NULL THEN RAISE EXCEPTION 'commercial proposal receipt mismatch'; END IF;
  PERFORM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,rev_agreement,7000,NULL);
  BEGIN
    PERFORM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,rev_agreement,8000,NULL);
    RAISE EXCEPTION 'changed commercial replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_revenue_shares(supplier_sess,repeat('c',64),supplier,50,NULL)
     WHERE agreement_id=rev_agreement AND decision='proposed' AND NOT effective) THEN RAISE EXCEPTION 'unaccepted terms effective'; END IF;
  BEGIN
    PERFORM becomuna_auth.decide_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_agreement,'accepted');
    RAISE EXCEPTION 'supplier self-accepted terms';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,rejected_share,6000,NULL);
  PERFORM becomuna_auth.propose_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,rev_rel,withdrawn_share,5000,NULL);
  PERFORM becomuna_auth.decide_curriculum_revenue_share(supplier_sess,repeat('c',64),supplier,withdrawn_share,'withdrawn');
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM becomuna_auth.decide_curriculum_revenue_share(sess,token,distributor,rejected_share,'rejected');
  SELECT * INTO result FROM becomuna_auth.decide_curriculum_revenue_share(sess,token,distributor,rev_agreement,'accepted');
  IF result.decision<>'accepted' OR result.supplier_share_bps<>7000 OR result.decided_at IS NULL THEN RAISE EXCEPTION 'commercial acceptance receipt mismatch'; END IF;
  PERFORM becomuna_auth.decide_curriculum_revenue_share(sess,token,distributor,rev_agreement,'accepted');
  BEGIN
    PERFORM becomuna_auth.decide_curriculum_revenue_share(sess,token,distributor,withdrawn_share,'accepted');
    RAISE EXCEPTION 'withdrawn proposal accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.decide_curriculum_revenue_share(sess,token,distributor,rejected_share,'accepted');
    RAISE EXCEPTION 'rejected proposal accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF (SELECT count(*) FROM becomuna_auth.list_curriculum_revenue_shares(sess,token,distributor,50,NULL))<>3
    OR (SELECT count(*) FROM becomuna_auth.list_curriculum_revenue_shares(sess,token,distributor,50,NULL) WHERE effective)<>1 THEN
    RAISE EXCEPTION 'commercial agreement inventory mismatch'; END IF;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',buyer::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_revenue_shares(buyer_sess,repeat('d',64),buyer,50,NULL)) THEN
    RAISE EXCEPTION 'foreign commercial agreements exposed'; END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM revenue_share_agreements WHERE id=rev_agreement AND curriculum_proposed_by=supplier_actor AND curriculum_decided_by=seller_actor AND curriculum_decision='accepted')
    OR (SELECT count(*) FROM revenue_share_agreements WHERE relationship_id=rev_rel)<>3 THEN
    RAISE EXCEPTION 'commercial decision lineage mismatch'; END IF;
  BEGIN
    UPDATE revenue_share_agreements SET terms='{}' WHERE id=rev_agreement;
    RAISE EXCEPTION 'accepted compensation mutable';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM revenue_share_agreements WHERE id=rev_agreement;
    RAISE EXCEPTION 'accepted compensation deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id','',true);

  INSERT INTO currencies(id,code,minor_units) VALUES(gen_random_uuid(),'USD',2) ON CONFLICT(code) DO NOTHING;
  -- Only initial identity and permission bootstrap precedes native commands.
  INSERT INTO roles(id,code,name) VALUES(catalog_role,'fixture_catalog_'||catalog_role::text,'Fixture catalog');
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_catalog') ON CONFLICT(code) DO NOTHING;
  SELECT id INTO catalog_permission FROM permissions WHERE code='write_catalog';
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),catalog_role,catalog_permission);
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_enrollment') ON CONFLICT(code) DO NOTHING;
  INSERT INTO role_permissions(id,role_id,permission_id)
    SELECT gen_random_uuid(),catalog_role,id FROM permissions WHERE code='write_enrollment';
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
    (gen_random_uuid(),buyer_actor,catalog_role,buyer_ref,now()-interval '1 hour'),
    (gen_random_uuid(),paid_buyer_actor,catalog_role,paid_buyer_ref,now()-interval '1 hour'),
    (gen_random_uuid(),seller_actor,catalog_role,dst,now()-interval '1 hour'),
    (gen_random_uuid(),supplier_actor,catalog_role,src,now()-interval '1 hour');
  IF NOT activation_rehearsal THEN
    GRANT EXECUTE ON FUNCTION
      becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]),
      becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz)
      TO becomuna_app;
  END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM becomuna_auth.establish_operation(supplier_sess,repeat('c',64),supplier_op,supplier,'Owned learning','community_learning');
  PERFORM becomuna_auth.begin_file_upload(supplier_sess,repeat('c',64),supplier_op,asset_new,'application/pdf',1024,asset_digest,NULL,NULL);
  -- These two existing Files commands consume evidence verified by the service
  -- boundary. The SQL regression supplies synthetic storage/scanner evidence;
  -- it does not claim an actual upload, scan, or signed-object delivery.
  PERFORM becomuna_auth.verify_file_upload(supplier_sess,repeat('c',64),supplier_op,asset_new);
  SELECT * INTO result FROM becomuna_auth.activate_file_upload(supplier_sess,repeat('c',64),supplier_op,asset_new,'synthetic','sql-regression-only',asset_digest);
  IF result.asset_id IS DISTINCT FROM asset_new THEN RAISE EXCEPTION 'native file activation mismatch'; END IF;
  PERFORM becomuna_auth.grant_content_rights(supplier_sess,repeat('c',64),supplier_op,asset_new,owner_grant);
  PERFORM becomuna_auth.author_curriculum(supplier_sess,repeat('c',64),supplier_op,course,cv,'Course v1','COURSE-'||course::text,1,
    jsonb_build_array(jsonb_build_object('id',unit_id_new,'title','Unit','lessons',
      jsonb_build_array(jsonb_build_object('id',lesson_id_new,'title','Lesson','activities',
        jsonb_build_array(jsonb_build_object('id',activity_id_new,'title','Reading','kind','reading',
          'assetId',asset_new,'linkId',gen_random_uuid())))))));
  PERFORM becomuna_auth.review_curriculum(supplier_sess,repeat('c',64),supplier_op,cv,gen_random_uuid(),'approved','native-marketplace-review');
  SELECT * INTO result FROM becomuna_auth.publish_curriculum(supplier_sess,repeat('c',64),supplier_op,cv,manifest_new);
  IF result.manifest_id IS DISTINCT FROM manifest_new OR result.state<>'published' THEN
    RAISE EXCEPTION 'native curriculum publication mismatch'; END IF;
  PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,prog,pv,offer,ov,'Product','Course license','Native curriculum',1,false,ARRAY[cv]);
  PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,ov,price_free,0,'USD',NULL);
  PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,ov,price_paid,100,'USD',NULL);
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM file_upload_intents WHERE id=asset_new AND activated_asset_id=asset_new AND state='verified')
    OR NOT EXISTS(SELECT 1 FROM content_manifest_items WHERE manifest_id=manifest_new AND asset_id=asset_new AND rights_grant_id=owner_grant AND digest=asset_digest)
    OR NOT EXISTS(SELECT 1 FROM activity_assets WHERE activity_id=activity_id_new AND asset_id=asset_new)
    OR NOT EXISTS(SELECT 1 FROM offering_courses WHERE offering_version_id=ov AND course_version_id=cv)
    OR (SELECT count(*) FROM prices WHERE offering_version_id=ov)<>2 THEN
    RAISE EXCEPTION 'native publication and pricing persistence mismatch'; END IF;
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  -- Explicit publisher authorization, not synthetic distribution grants.
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.grant_curriculum_distribution_right(sess,token,supplier,distributor,asset_new,dist_grant,mandate_end);
    RESET ROLE;
    RAISE EXCEPTION 'distributor granted supplier rights';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,now()-interval '1 day');
    RESET ROLE;
    RAISE EXCEPTION 'expired grant accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,mandate_end);
    RESET ROLE;
    RAISE EXCEPTION 'grant crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,mandate_end);
    RESET ROLE;
    RAISE EXCEPTION 'grant escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,mandate_end);
  RESET ROLE;
  IF result.grant_id IS DISTINCT FROM dist_grant OR result.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'distribution grant receipt mismatch'; END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,mandate_end);
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,license_end);
    RESET ROLE;
    RAISE EXCEPTION 'changed grant replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,gen_random_uuid(),mandate_end);
    RESET ROLE;
    RAISE EXCEPTION 'overlapping grant accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(sess,token,supplier,distributor,cv,ov,price_free,da,mandate_end,license_end,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'distributor impersonated supplier';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_free,da,mandate_end,license_end,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'proposal crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_free,da,mandate_end,license_end,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'proposal escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_free,da,mandate_end,license_end,NULL);
  RESET ROLE;
  IF result.state IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'proposal receipt mismatch'; END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_free,da,mandate_end,license_end,NULL);
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_paid,da,mandate_end,license_end,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'changed proposal accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_paid,paid_da,mandate_end,license_end,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'paid offer without explicit compensation accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_paid,paid_da,mandate_end,license_end,rejected_share);
    RESET ROLE;
    RAISE EXCEPTION 'rejected compensation permitted a paid listing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_paid,paid_da,mandate_end,license_end,withdrawn_share);
    RESET ROLE;
    RAISE EXCEPTION 'withdrawn compensation permitted a paid listing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.propose_curriculum_distribution(supplier_sess,repeat('c',64),supplier,distributor,cv,ov,price_paid,paid_da,mandate_end,license_end,rev_agreement);
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.accept_curriculum_distribution(supplier_sess,repeat('c',64),da);
    RESET ROLE;
    RAISE EXCEPTION 'supplier accepted on behalf of distributor';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,50,NULL))
    THEN RAISE EXCEPTION 'draft listing discoverable'; END IF;
    RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
    RESET ROLE;
    RAISE EXCEPTION 'unaccepted mandate purchasable';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  -- A dual-role session must not act on a record in a different selected workspace.
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.accept_curriculum_distribution(sess,token,da);
    RESET ROLE;
    RAISE EXCEPTION 'acceptance crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.accept_curriculum_distribution(sess,token,da);
  RESET ROLE;
  IF result.state IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'acceptance receipt mismatch'; END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.accept_curriculum_distribution(sess,token,da);
  RESET ROLE;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.accept_curriculum_distribution(sess,token,paid_da);
  RESET ROLE;
  IF (SELECT count(*) FROM distribution_agreements WHERE id IN (da,paid_da) AND state='active' AND curriculum_proposed_by=supplier_actor AND curriculum_accepted_by=seller_actor)<>2 THEN
    RAISE EXCEPTION 'supplier/distributor cannot have multiple approved offers'; END IF;
  BEGIN
    UPDATE distribution_agreements SET terms='{}' WHERE id=da;
    RAISE EXCEPTION 'accepted terms mutable';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),paid_buyer,da,price_free,free_order,free_line,order_request);
    RESET ROLE;
    RAISE EXCEPTION 'buyer impersonated another organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,paid_da,price_free,free_order,free_line,order_request);
    RESET ROLE;
    RAISE EXCEPTION 'substituted price accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Loss of distribution rights must hide the offer and block checkout, even
  -- when the accepted agreement itself still appears active.
  BEGIN
    PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.revoke_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,dist_grant);
    RESET ROLE;
    PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
    SET LOCAL ROLE becomuna_app;
    IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,50,NULL))
      THEN RAISE EXCEPTION 'offer with revoked asset rights discoverable'; END IF;
      RESET ROLE;
    BEGIN
      SET LOCAL ROLE becomuna_app;
      PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
      RESET ROLE;
      RAISE EXCEPTION 'offer with revoked asset rights purchasable';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION USING ERRCODE='PZ014',MESSAGE='rollback test-only distribution revocation';
  EXCEPTION WHEN SQLSTATE 'PZ014' THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
    RESET ROLE;
    RAISE EXCEPTION 'purchase crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',buyer::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
    RESET ROLE;
    RAISE EXCEPTION 'purchase escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
  RESET ROLE;
  IF result.state IS DISTINCT FROM 'submitted' OR result.course_version_id IS DISTINCT FROM cv THEN
    RAISE EXCEPTION 'order receipt mismatch'; END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,paid_da,price_paid,free_order,free_line,order_request);
    RESET ROLE;
    RAISE EXCEPTION 'changed order replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.submit_curriculum_purchase(paid_buyer_sess,repeat('e',64),paid_buyer,paid_da,price_paid,paid_order,paid_line,paid_order_request);
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM purchase_order_lines WHERE id IN (free_line,paid_line) AND requested_deployment_id IS NOT NULL)
    OR (SELECT count(*) FROM purchase_orders WHERE id IN (free_order,paid_order))<>2 THEN
    RAISE EXCEPTION 'order scope or duplicate mismatch'; END IF;

  IF readback_rehearsal THEN
    IF NOT has_function_privilege('becomuna_app','becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid)','EXECUTE')
      OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE p.oid='becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid)'::regprocedure
          AND a.grantee=0 AND a.privilege_type='EXECUTE')
      OR has_table_privilege('becomuna_app','public.purchase_orders','SELECT')
      OR has_table_privilege('becomuna_app','public.purchase_order_lines','SELECT') THEN
      RAISE EXCEPTION 'purchase readback ACL mismatch'; END IF;
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(paid_buyer_sess,repeat('e',64),paid_buyer,paid_order,1,NULL)
      WHERE order_id=paid_order AND order_state='submitted' AND unit_amount=100
        AND invoice_id IS NULL AND gross_allocated IS NULL AND invoice_outstanding IS NULL
        AND license_id IS NULL AND NOT payment_ready) THEN
      RAISE EXCEPTION 'pending paid order not recoverable'; END IF;
    IF EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(paid_buyer_sess,repeat('e',64),paid_buyer,free_order,1,NULL)) THEN
      RAISE EXCEPTION 'foreign buyer order exposed'; END IF;
    BEGIN
      PERFORM becomuna_auth.read_curriculum_purchases(paid_buyer_sess,repeat('e',64),paid_buyer,NULL,102,NULL);
      RAISE EXCEPTION 'invalid page accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM set_config('becomuna.workspace_organization_id',buyer::text,true);
    BEGIN
      PERFORM becomuna_auth.read_curriculum_purchases(paid_buyer_sess,repeat('e',64),paid_buyer,NULL,50,NULL);
      RAISE EXCEPTION 'purchase read crossed selected organization';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.workspace_organization_id',paid_buyer::text,true);
    PERFORM set_config('becomuna.workspace_organization_wide','false',true);
    BEGIN
      PERFORM becomuna_auth.read_curriculum_purchases(paid_buyer_sess,repeat('e',64),paid_buyer,NULL,50,NULL);
      RAISE EXCEPTION 'purchase read escaped narrow workspace';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.workspace_organization_id','',true);
    PERFORM set_config('becomuna.workspace_organization_wide','true',true);
    PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
    IF EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(supplier_sess,repeat('c',64),supplier,NULL,50,NULL)) THEN
      RAISE EXCEPTION 'supplier without distributor or buyer role saw purchases'; END IF;
    PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
    SELECT * INTO result FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,NULL,1,NULL);
    IF result.order_id IS DISTINCT FROM LEAST(free_order,paid_order) OR
      (SELECT count(*) FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,NULL,101,result.order_id))<>1 THEN
      RAISE EXCEPTION 'seller order pagination mismatch'; END IF;
    PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
    RESET ROLE;
  END IF;

  -- Actual protected marketplace projections, no raw table reads or fake UI.
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'marketplace discovery crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',buyer::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'marketplace discovery escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_acquired_curriculum(buyer_sess,repeat('d',64),buyer,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'acquired library crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',buyer::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_acquired_curriculum(buyer_sess,repeat('d',64),buyer,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'acquired library escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  IF (SELECT count(*) FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,50,NULL))<>2
    OR (SELECT count(*) FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,'not found',50,NULL))<>0
    OR (SELECT count(*) FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,'synthetic supplier',50,NULL))<>2
    THEN RAISE EXCEPTION 'marketplace visibility or search mismatch'; END IF;
    RESET ROLE;
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,1,NULL);
  RESET ROLE;
  SET LOCAL ROLE becomuna_app;
  IF (SELECT count(*) FROM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),buyer,NULL,1,result.listing_id))<>1
    THEN RAISE EXCEPTION 'marketplace cursor mismatch'; END IF;
    RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_curriculum_marketplace(buyer_sess,repeat('d',64),paid_buyer,NULL,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'cross-tenant marketplace scope accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE becomuna_app;
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_acquired_curriculum(buyer_sess,repeat('d',64),buyer,50,NULL))
    THEN RAISE EXCEPTION 'unfulfilled order appeared in library'; END IF;
    RESET ROLE;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_managed_curriculum_listings(supplier_sess,repeat('c',64),supplier,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'publisher listing read crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_managed_curriculum_listings(supplier_sess,repeat('c',64),supplier,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'publisher listing read escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.revoke_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,dist_grant);
    RESET ROLE;
    RAISE EXCEPTION 'distribution revocation crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.revoke_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,dist_grant);
    RESET ROLE;
    RAISE EXCEPTION 'distribution revocation escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  IF (SELECT count(*) FROM becomuna_auth.list_managed_curriculum_listings(supplier_sess,repeat('c',64),supplier,50,NULL))<>2
    OR EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_marketplace(supplier_sess,repeat('c',64),supplier,NULL,50,NULL))
    THEN RAISE EXCEPTION 'supplier listing scope mismatch'; END IF;
    RESET ROLE;
  -- Delist only after the two orders have been submitted. Neither existing
  -- orders nor later licensed adoption may depend on listing visibility.
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.withdraw_curriculum_listing(buyer_sess,repeat('d',64),buyer,da);
    RESET ROLE;
    RAISE EXCEPTION 'unrelated buyer withdrew listing';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.withdraw_curriculum_listing(supplier_sess,repeat('c',64),supplier,da);
    RESET ROLE;
    RAISE EXCEPTION 'withdrawal crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.withdraw_curriculum_listing(supplier_sess,repeat('c',64),supplier,da);
    RESET ROLE;
    RAISE EXCEPTION 'withdrawal escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.withdraw_curriculum_listing(supplier_sess,repeat('c',64),supplier,da);
  RESET ROLE;
  IF result.listing_state IS DISTINCT FROM 'withdrawn' OR result.withdrawn_at IS NULL THEN
    RAISE EXCEPTION 'supplier withdrawal receipt mismatch'; END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.withdraw_curriculum_listing(supplier_sess,repeat('c',64),supplier,da);
  RESET ROLE;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.withdraw_curriculum_listing(sess,token,distributor,paid_da);
  RESET ROLE;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.accept_curriculum_distribution(sess,token,da);
  RESET ROLE;
  IF (SELECT count(*) FROM distribution_agreements WHERE id IN (da,paid_da)
    AND state='active' AND curriculum_listing_withdrawn_at IS NOT NULL)<>2
    OR NOT EXISTS(SELECT 1 FROM distribution_agreements WHERE id=da AND curriculum_listing_withdrawn_by=supplier_actor)
    OR NOT EXISTS(SELECT 1 FROM distribution_agreements WHERE id=paid_da AND curriculum_listing_withdrawn_by=seller_actor) THEN
    RAISE EXCEPTION 'withdrawal did not preserve agreement and audit lineage'; END IF;
  BEGIN
    UPDATE distribution_agreements SET curriculum_listing_withdrawn_at=NULL,curriculum_listing_withdrawn_by=NULL WHERE id=da;
    RAISE EXCEPTION 'withdrawn listing reopened in place';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,free_order,free_line,order_request);
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(buyer_sess,repeat('d',64),buyer,da,price_free,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    RESET ROLE;
    RAISE EXCEPTION 'withdrawn free listing accepted new purchase';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.submit_curriculum_purchase(paid_buyer_sess,repeat('e',64),paid_buyer,paid_da,price_paid,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    RESET ROLE;
    RAISE EXCEPTION 'withdrawn paid listing accepted new purchase';
  EXCEPTION WHEN check_violation THEN NULL; END;

  SET LOCAL ROLE becomuna_app;
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_marketplace(paid_buyer_sess,repeat('e',64),paid_buyer,NULL,50,NULL))
    THEN RAISE EXCEPTION 'withdrawn offer appeared in marketplace'; END IF;
    RESET ROLE;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  IF (SELECT count(*) FROM becomuna_auth.list_managed_curriculum_listings(sess,token,distributor,50,NULL) WHERE listing_state='withdrawn')<>2
    THEN RAISE EXCEPTION 'withdrawn listing lost from management'; END IF;
    RESET ROLE;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  -- Buyer cannot issue the seller's invoice, even with finance authority.
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM becomuna_auth.invoice_personal_purchase(paid_buyer_sess,repeat('e',64),paid_order,invoice,invoice_line,obligation);
    RAISE EXCEPTION 'buyer issued seller invoice';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  -- Organization finance permission must not escape the selected workspace.
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    PERFORM becomuna_auth.invoice_personal_purchase(sess,token,paid_order,invoice,invoice_line,obligation);
    RAISE EXCEPTION 'invoice crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    PERFORM becomuna_auth.invoice_personal_purchase(sess,token,paid_order,invoice,invoice_line,obligation);
    RAISE EXCEPTION 'invoice escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  SELECT * INTO result FROM becomuna_auth.invoice_personal_purchase(sess,token,paid_order,invoice,invoice_line,obligation);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  IF result.state IS DISTINCT FROM 'issued' OR result.total IS DISTINCT FROM 100::numeric
    OR result.invoice_id IS DISTINCT FROM invoice THEN RAISE EXCEPTION 'institutional invoice receipt mismatch'; END IF;
  PERFORM becomuna_auth.invoice_personal_purchase(sess,token,paid_order,invoice,invoice_line,obligation);
  BEGIN
    PERFORM becomuna_auth.invoice_personal_purchase(sess,token,paid_order,gen_random_uuid(),invoice_line,obligation);
    RAISE EXCEPTION 'changed invoice retry accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.invoice_personal_purchase(sess,token,free_order,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    RAISE EXCEPTION 'free order unnecessarily invoiced';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM invoices i JOIN invoice_lines il ON il.invoice_id=i.id
    JOIN financial_obligations fo ON fo.id=il.obligation_id JOIN purchase_orders po ON po.id=paid_order
    WHERE i.id=invoice AND i.payer_id=paid_buyer AND i.payer_person_id IS NULL AND i.issuer_id=distributor
      AND il.id=invoice_line AND fo.id=obligation AND fo.payer_organization_id=paid_buyer
      AND fo.reference='purchase-line:'||paid_line::text AND il.amount=100 AND po.state='accepted')
    OR (SELECT count(*) FROM financial_obligations WHERE reference='purchase-line:'||paid_line::text)<>1
    THEN RAISE EXCEPTION 'organizational invoice lineage mismatch'; END IF;

  -- 0134: hosted checkout by buyer finance, verified provider payment, seller
  -- fulfillment, then the seller and supplier payouts and their reversals.
  -- Everything rolls back so the remaining lifecycle is unchanged.
  IF to_regprocedure('becomuna_auth.start_curriculum_checkout(uuid,text,uuid,uuid)') IS NOT NULL THEN
  BEGIN
    DECLARE
      seller_acct uuid:=gen_random_uuid(); supplier_acct uuid:=gen_random_uuid();
      pay_id uuid; terms record; payout record; rev record; ref_refund uuid:=gen_random_uuid();
      lost uuid:=gen_random_uuid(); st supplier_transfers%ROWTYPE; t seller_transfers%ROWTYPE;
    BEGIN
      SET LOCAL ROLE becomuna_payment_worker;
      IF EXISTS(SELECT 1 FROM becomuna_auth.provider_purchase_terms(paid_order)) THEN
        RAISE EXCEPTION 'curriculum order payable before checkout'; END IF;
      RESET ROLE;
      -- The seller cannot open the buyer's checkout.
      PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
      PERFORM set_config('becomuna.workspace_organization_id',paid_buyer::text,true);
      PERFORM set_config('becomuna.workspace_organization_wide','true',true);
      SET LOCAL ROLE becomuna_app;
      BEGIN
        PERFORM becomuna_auth.start_curriculum_checkout(sess,token,paid_buyer,paid_order);
        RAISE EXCEPTION 'seller opened buyer checkout';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
      PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
      BEGIN
        PERFORM becomuna_auth.start_curriculum_checkout(paid_buyer_sess,repeat('e',64),paid_buyer,paid_order);
        RAISE EXCEPTION 'checkout crossed selected organization';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      PERFORM set_config('becomuna.workspace_organization_id',paid_buyer::text,true);
      SELECT * INTO terms FROM becomuna_auth.start_curriculum_checkout(paid_buyer_sess,repeat('e',64),paid_buyer,paid_order);
      IF terms.invoice_id IS DISTINCT FROM invoice OR terms.total<>100 OR terms.currency<>'USD' THEN
        RAISE EXCEPTION 'curriculum checkout terms mismatch'; END IF;
      PERFORM becomuna_auth.start_curriculum_checkout(paid_buyer_sess,repeat('e',64),paid_buyer,paid_order);
      RESET ROLE;
      IF (SELECT started_by FROM curriculum_checkouts WHERE order_id=paid_order) IS DISTINCT FROM paid_buyer_actor THEN
        RAISE EXCEPTION 'checkout starter not recorded'; END IF;
      -- The payment worker records the verified provider payment.
      SET LOCAL ROLE becomuna_payment_worker;
      SELECT * INTO terms FROM becomuna_auth.provider_purchase_terms(paid_order);
      IF terms.buyer_kind<>'organization' OR terms.amount<>100 OR terms.invoice_id IS DISTINCT FROM invoice THEN
        RAISE EXCEPTION 'curriculum provider terms mismatch'; END IF;
      SELECT * INTO terms FROM becomuna_auth.record_provider_payment('stripe','acct_platform','evt_ws08',
        repeat('a',64),paid_order,'pi_ws08',100,'usd',gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
      IF terms.allocation_id IS NULL OR terms.outstanding<>0 OR terms.replayed THEN
        RAISE EXCEPTION 'curriculum provider payment not applied'; END IF;
      pay_id:=terms.payment_id;
      RESET ROLE;
      IF (SELECT allocated_by FROM payment_line_allocations WHERE payment_id=pay_id) IS DISTINCT FROM paid_buyer_actor THEN
        RAISE EXCEPTION 'allocation actor is not the checkout starter'; END IF;
      PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
      PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
      SET LOCAL ROLE becomuna_app;
      PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,paid_order,paid_line,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
      RESET ROLE;
      -- No payout until both parties' accounts are active.
      INSERT INTO seller_payout_accounts(id,organization_id,provider,provider_account,external_id,state,payouts_enabled,fee_basis_points)
      VALUES(seller_acct,distributor,'stripe','acct_platform','acct_seller','active',true,1000),
            (supplier_acct,supplier,'stripe','acct_platform','acct_supplier','onboarding',false,1000);
      SET LOCAL ROLE becomuna_payment_worker;
      IF EXISTS(SELECT 1 FROM becomuna_auth.pending_curriculum_payouts('stripe','acct_platform',0,50)) THEN
        RAISE EXCEPTION 'payout without supplier account'; END IF;
      RESET ROLE;
      UPDATE seller_payout_accounts SET state='active',payouts_enabled=true WHERE id=supplier_acct;
      SET LOCAL ROLE becomuna_payment_worker;
      IF EXISTS(SELECT 1 FROM becomuna_auth.pending_seller_transfers('stripe','acct_platform',0,50)) THEN
        RAISE EXCEPTION 'curriculum sale in personal payouts'; END IF;
      IF EXISTS(SELECT 1 FROM becomuna_auth.pending_curriculum_payouts('stripe','acct_platform',48,50)) THEN
        RAISE EXCEPTION 'curriculum payout before hold'; END IF;
      SELECT * INTO payout FROM becomuna_auth.pending_curriculum_payouts('stripe','acct_platform',0,50);
      IF payout.payment_id IS DISTINCT FROM pay_id OR payout.gross<>100 OR payout.fee<>10
        OR payout.supplier_share<>70 OR payout.net<>20 OR payout.destination<>'acct_seller'
        OR payout.supplier_destination<>'acct_supplier' THEN
        RAISE EXCEPTION 'curriculum payout terms mismatch: %', row_to_json(payout); END IF;
      BEGIN
        PERFORM becomuna_auth.record_curriculum_payout('stripe','acct_platform',pay_id,seller_acct,'tr_seller',
          supplier_acct,'tr_supplier',100,10,60,30,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
        RAISE EXCEPTION 'changed payout split recorded';
      EXCEPTION WHEN check_violation THEN NULL; END;
      PERFORM becomuna_auth.record_curriculum_payout('stripe','acct_platform',pay_id,seller_acct,'tr_seller',
        supplier_acct,'tr_supplier',100,10,70,20,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
      IF NOT (SELECT replayed FROM becomuna_auth.record_curriculum_payout('stripe','acct_platform',pay_id,seller_acct,'tr_seller',
          supplier_acct,'tr_supplier',100,10,70,20,gen_random_uuid(),gen_random_uuid(),gen_random_uuid())) THEN
        RAISE EXCEPTION 'payout replay not recognized'; END IF;
      BEGIN
        PERFORM becomuna_auth.record_curriculum_payout('stripe','acct_platform',pay_id,seller_acct,'tr_seller',
          supplier_acct,'tr_other',100,10,70,20,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
        RAISE EXCEPTION 'conflicting payout replay accepted';
      EXCEPTION WHEN unique_violation THEN NULL; END;
      IF EXISTS(SELECT 1 FROM becomuna_auth.pending_curriculum_payouts('stripe','acct_platform',0,50)) THEN
        RAISE EXCEPTION 'paid sale still pending'; END IF;
      RESET ROLE;
      SELECT * INTO t FROM seller_transfers WHERE payment_id=pay_id;
      SELECT * INTO st FROM supplier_transfers WHERE payment_id=pay_id;
      IF t.net<>20 OR t.supplier_share<>70 OR t.fee<>10 OR st.amount<>70 OR st.external_id<>'tr_supplier'
        OR NOT EXISTS(SELECT 1 FROM partner_payables WHERE id=st.payable_id AND state='paid' AND amount=70
          AND payee_id=supplier AND payment_id=pay_id) THEN
        RAISE EXCEPTION 'curriculum payout records mismatch'; END IF;
      -- A refund of 40 then a lost dispute of 60 take back each party's share.
      INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
      VALUES(ref_refund,pay_id,'re_ws08',40,'settled',now());
      SET LOCAL ROLE becomuna_payment_worker;
      SELECT * INTO rev FROM becomuna_auth.pending_supplier_reversals('stripe','acct_platform',50);
      IF rev.source<>'refund' OR rev.source_id<>ref_refund OR rev.amount<>28 OR rev.transfer_reference<>'tr_supplier' THEN
        RAISE EXCEPTION 'supplier refund reversal mismatch: %', row_to_json(rev); END IF;
      PERFORM becomuna_auth.record_supplier_reversal('stripe','acct_platform','refund',ref_refund,'trr_supplier1',28,gen_random_uuid());
      IF NOT (SELECT replayed FROM becomuna_auth.record_supplier_reversal('stripe','acct_platform','refund',ref_refund,'trr_supplier1',28,gen_random_uuid())) THEN
        RAISE EXCEPTION 'supplier reversal replay not recognized'; END IF;
      SELECT * INTO rev FROM becomuna_auth.pending_transfer_reversals('stripe','acct_platform',50);
      IF rev.amount<>8 THEN RAISE EXCEPTION 'seller refund reversal mismatch: %', row_to_json(rev); END IF;
      PERFORM becomuna_auth.record_transfer_reversal('stripe','acct_platform',ref_refund,'trr_seller1',8,gen_random_uuid());
      RESET ROLE;
      INSERT INTO payment_disputes(id,payment_id,provider,provider_account,external_id,amount,currency,reason,state,opened_at,closed_at)
      VALUES(lost,pay_id,'stripe','acct_platform','dp_ws08',60,'USD','fraudulent','lost',now(),now());
      SET LOCAL ROLE becomuna_payment_worker;
      SELECT * INTO rev FROM becomuna_auth.pending_supplier_reversals('stripe','acct_platform',50);
      IF rev.source<>'dispute' OR rev.amount<>42 THEN
        RAISE EXCEPTION 'supplier dispute reversal mismatch: %', row_to_json(rev); END IF;
      BEGIN
        PERFORM becomuna_auth.record_supplier_reversal('stripe','acct_platform','dispute',lost,'trr_supplier2',43,gen_random_uuid());
        RAISE EXCEPTION 'supplier over-reversal accepted';
      EXCEPTION WHEN check_violation THEN NULL; END;
      PERFORM becomuna_auth.record_supplier_reversal('stripe','acct_platform','dispute',lost,'trr_supplier2',42,gen_random_uuid());
      IF EXISTS(SELECT 1 FROM becomuna_auth.pending_supplier_reversals('stripe','acct_platform',50)) THEN
        RAISE EXCEPTION 'supplier reversal still pending'; END IF;
      RESET ROLE;
      IF (SELECT reversed FROM supplier_transfers WHERE id=st.id)<>70 THEN
        RAISE EXCEPTION 'supplier transfer not fully reversed'; END IF;
      -- Statements: supplier finance sees its transfer; the buyer sees none.
      PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
      PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
      SET LOCAL ROLE becomuna_app;
      IF NOT EXISTS(SELECT 1 FROM becomuna_auth.organization_supplier_transfers(supplier,50)
          WHERE transfer_id=st.id AND amount=70 AND reversed=70 AND distributor_id=distributor) THEN
        RAISE EXCEPTION 'supplier statement mismatch'; END IF;
      PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
      PERFORM set_config('becomuna.workspace_organization_id',paid_buyer::text,true);
      IF EXISTS(SELECT 1 FROM becomuna_auth.organization_supplier_transfers(supplier,50)) THEN
        RAISE EXCEPTION 'supplier statement exposed to buyer'; END IF;
      PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
      PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
      IF NOT EXISTS(SELECT 1 FROM becomuna_auth.organization_seller_transfers(distributor,50)
          WHERE transfer_id=t.id AND supplier_share=70 AND net=20) THEN
        RAISE EXCEPTION 'seller statement mismatch'; END IF;
      RESET ROLE;
      PERFORM set_config('becomuna.workspace_organization_id','',true);
      RAISE EXCEPTION USING ERRCODE='PZ034', MESSAGE='roll back curriculum payout rehearsal';
    END;
  EXCEPTION WHEN SQLSTATE 'PZ034' THEN NULL; END;
  END IF;

  BEGIN
    UPDATE purchase_order_lines SET curriculum_distribution_agreement_id=NULL WHERE id=free_line;
    RAISE EXCEPTION 'mutable terms pin accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,paid_order,paid_line,gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    RESET ROLE;
    RAISE EXCEPTION 'unpaid purchase fulfilled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Roll back the temporary termination; no forbidden reactivation.
  BEGIN
    UPDATE distribution_agreements SET state='terminated' WHERE id=da;
    BEGIN
      SET LOCAL ROLE becomuna_app;
      PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,license,fulfillment,request);
      RESET ROLE;
      RAISE EXCEPTION 'terminated agreement fulfilled';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='rollback temporary termination';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,license,fulfillment,request);
    RESET ROLE;
    RAISE EXCEPTION 'foreign session fulfilled';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.revoke_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,dist_grant);
    RESET ROLE;
    PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
    BEGIN
      SET LOCAL ROLE becomuna_app;
      PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,license,fulfillment,request);
      RESET ROLE;
      RAISE EXCEPTION 'license fulfilled without asset distribution grant';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION USING ERRCODE='PZ011',MESSAGE='rollback synthetic revocation';
  EXCEPTION WHEN SQLSTATE 'PZ011' THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,license,fulfillment,request);
    RESET ROLE;
    RAISE EXCEPTION 'operation-only workspace fulfilled institutional purchase';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,license,fulfillment,request);
  RESET ROLE;
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  IF result.license_id IS DISTINCT FROM license OR result.state IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'free fulfillment receipt mismatch';
  END IF;
  SET LOCAL ROLE becomuna_app;
  PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,license,fulfillment,request);
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,free_order,free_line,gen_random_uuid(),fulfillment,request);
    RESET ROLE;
    RAISE EXCEPTION 'changed fulfillment replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF NOT EXISTS (SELECT 1 FROM content_licenses cl JOIN purchase_fulfillments pf ON pf.content_license_id=cl.id
      JOIN purchase_order_lines pl ON pl.id=pf.line_id JOIN purchase_orders po ON po.id=pl.order_id
      WHERE cl.id=license AND cl.licensee_id=buyer AND cl.course_version_id=cv AND cl.valid_to=license_end
        AND cl.terms->>'supplierId'=supplier::text AND cl.terms->>'distributionAgreementId'=da::text
        AND pf.id=fulfillment AND po.id=free_order AND po.state='completed' AND pl.state='fulfilled')
    OR (SELECT count(*) FROM purchase_fulfillments WHERE line_id=free_line)<>1
    OR EXISTS(SELECT 1 FROM purchase_fulfillments WHERE line_id=paid_line) THEN
    RAISE EXCEPTION 'persisted fulfillment lineage mismatch';
  END IF;

  IF readback_rehearsal THEN
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,paid_order,1,NULL)
      WHERE order_state='accepted' AND invoice_id=invoice AND gross_allocated=0
        AND refunded=0 AND net_allocated=0 AND invoice_outstanding=100
        AND listing_withdrawn_at IS NOT NULL AND NOT payment_ready) THEN
      RAISE EXCEPTION 'unpaid withdrawn order recovery mismatch'; END IF;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,free_order,1,NULL)
      WHERE order_state='completed' AND line_state='fulfilled' AND unit_amount=0
        AND invoice_id IS NULL AND net_allocated IS NULL AND license_id=license
        AND license_effective AND NOT payment_ready) THEN
      RAISE EXCEPTION 'free acquired order recovery mismatch'; END IF;
    RESET ROLE;
    DECLARE split_payment uuid:=gen_random_uuid();
    BEGIN
      INSERT INTO payments(id,invoice_id,provider,external_id,amount,currency,state,settled_at,provider_account,request_key)
        VALUES(split_payment,invoice,'synthetic',split_payment::text,40,'USD','settled',now(),'fixture',gen_random_uuid());
      INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,verified_at,event_kind,payload_digest,state)
        VALUES(gen_random_uuid(),'synthetic','fixture',split_payment::text,split_payment,now(),'payment.settled',repeat('a',64),'applied');
      SET LOCAL ROLE becomuna_app;
      PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,split_payment,gen_random_uuid(),gen_random_uuid());
      IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,paid_order,1,NULL)
        WHERE net_allocated=40 AND gross_allocated=40 AND invoice_outstanding=60 AND NOT payment_ready) THEN
        RAISE EXCEPTION 'partially paid order recovery mismatch'; END IF;
      RESET ROLE;
      RAISE EXCEPTION USING ERRCODE='PZ016',MESSAGE='rollback isolated partial payment';
    EXCEPTION WHEN SQLSTATE 'PZ016' THEN NULL;
    END;
  END IF;

  -- Synthetic provider fact only: no real charge is created by this scenario.
  INSERT INTO payments(id,invoice_id,provider,external_id,amount,currency,state,settled_at,provider_account,request_key)
    VALUES(payment,invoice,'synthetic',payment::text,100,'USD','settled',now(),'fixture',gen_random_uuid());
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,allocation,allocation_request);
    RAISE EXCEPTION 'unverified payment allocated';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  -- Applied but unrelated event evidence must not authorize a B2B payment.
  BEGIN
    INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,verified_at,event_kind,payload_digest,state)
      VALUES(gen_random_uuid(),'synthetic','fixture',payment::text||'-wrong-kind',payment,now(),'refund.settled',repeat('a',64),'applied');
    SET LOCAL ROLE becomuna_app;
    BEGIN
      PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,allocation,allocation_request);
      RAISE EXCEPTION 'unrelated provider event authorized payment allocation';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE='PZ015',MESSAGE='rollback test-only wrong-kind event';
  EXCEPTION WHEN SQLSTATE 'PZ015' THEN NULL; END;
  INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,verified_at,event_kind,payload_digest,state)
    VALUES(gen_random_uuid(),'synthetic','fixture',payment::text,payment,now(),'payment.settled',repeat('a',64),'applied');
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.allocate_personal_purchase_payment(paid_buyer_sess,repeat('e',64),paid_order,payment,allocation,allocation_request);
    RAISE EXCEPTION 'buyer allocated seller payment';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,free_order,payment,allocation,allocation_request);
    RAISE EXCEPTION 'unrelated order allocated';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Organization finance permission must not escape the selected workspace.
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,allocation,allocation_request);
    RAISE EXCEPTION 'allocation crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,allocation,allocation_request);
    RAISE EXCEPTION 'allocation escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  SELECT * INTO result FROM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,allocation,allocation_request);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  IF result.allocation_id IS DISTINCT FROM allocation OR result.allocated IS DISTINCT FROM 100::numeric
    OR result.outstanding IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'allocation receipt mismatch'; END IF;
  PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,allocation,allocation_request);
  BEGIN
    PERFORM becomuna_auth.allocate_personal_purchase_payment(sess,token,paid_order,payment,gen_random_uuid(),allocation_request);
    RAISE EXCEPTION 'changed allocation replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RESET ROLE;
  IF (SELECT count(*) FROM payment_line_allocations WHERE payment_id=payment)<>1 THEN
    RAISE EXCEPTION 'duplicate allocation'; END IF;
  IF readback_rehearsal THEN
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,paid_order,1,NULL)
      WHERE net_allocated=100 AND invoice_outstanding=0 AND payment_ready AND license_id IS NULL) THEN
      RAISE EXCEPTION 'paid pending fulfillment recovery mismatch'; END IF;
    RESET ROLE;
  END IF;
  INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
    VALUES(refund,payment,'fixture-pending-refund',10,'pending',now());
  IF readback_rehearsal THEN
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,paid_order,1,NULL)
      WHERE net_allocated=100 AND NOT payment_ready) THEN
      RAISE EXCEPTION 'pending refund did not block financial readiness'; END IF;
    RESET ROLE;
  END IF;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.fulfill_curriculum_purchase(sess,token,paid_order,paid_line,paid_license,paid_fulfillment,paid_request);
    RESET ROLE;
    RAISE EXCEPTION 'purchase with pending refund fulfilled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE refunds SET state='cancelled' WHERE id=refund;
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.fulfill_curriculum_purchase(sess,token,paid_order,paid_line,paid_license,paid_fulfillment,paid_request);
  RESET ROLE;
  IF result.license_id IS DISTINCT FROM paid_license OR result.state IS DISTINCT FROM 'active'
    OR NOT EXISTS(SELECT 1 FROM content_licenses cl JOIN purchase_fulfillments pf ON pf.content_license_id=cl.id
      JOIN purchase_order_lines pl ON pl.id=pf.line_id JOIN purchase_orders po ON po.id=pl.order_id
      WHERE cl.id=paid_license AND cl.licensee_id=paid_buyer AND cl.course_version_id=cv
        AND pf.id=paid_fulfillment AND po.id=paid_order AND po.state='completed' AND pl.state='fulfilled')
    OR (SELECT count(*) FROM purchase_fulfillments WHERE line_id=paid_line)<>1 THEN
    RAISE EXCEPTION 'paid fulfillment lineage mismatch';
  END IF;

  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  IF (SELECT count(*) FROM becomuna_auth.list_acquired_curriculum(buyer_sess,repeat('d',64),buyer,50,NULL) WHERE license_id=license AND license_effective)<>1
    THEN RAISE EXCEPTION 'acquired license missing after delisting'; END IF;
    RESET ROLE;
  BEGIN
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.list_acquired_curriculum(buyer_sess,repeat('d',64),paid_buyer,50,NULL);
    RESET ROLE;
    RAISE EXCEPTION 'foreign library visible';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Actual canonical Class adoption, under existing restricted application role.
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  PERFORM becomuna_auth.establish_operation(buyer_sess,repeat('d',64),buyer_op,buyer,'Buyer learning','community_learning');
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  PERFORM becomuna_auth.establish_operation(paid_buyer_sess,repeat('e',64),paid_op,paid_buyer,'Paid learning','community_learning');
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  PERFORM becomuna_auth.establish_operation(sess,token,seller_op,distributor,'Unlicensed learning','community_learning');
  -- A commercial license is not a tuition offering. Every delivering institution
  -- publishes its own local offering. Even a licensed buyer cannot deploy the SKU.
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.deploy_offering(buyer_sess,repeat('d',64),buyer_op,ov,gen_random_uuid(),
      gen_random_uuid(),'Invalid commercial delivery',now(),now()+interval '1 day');
    RAISE EXCEPTION 'commercial license offering deployed';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM<>'curriculum license offering cannot be deployed as a delivery offering' THEN RAISE; END IF;
  END;
  PERFORM becomuna_auth.publish_offering(buyer_sess,repeat('d',64),buyer_op,gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),buyer_delivery_version,'Buyer program','Local free delivery','Independent tuition',1,false);
  PERFORM becomuna_auth.publish_offering_price(buyer_sess,repeat('d',64),buyer,buyer_delivery_version,
    gen_random_uuid(),0,'USD',NULL);
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  PERFORM becomuna_auth.publish_offering(paid_buyer_sess,repeat('e',64),paid_op,gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),paid_delivery_version,'Paid buyer program','Locally sponsored delivery','Independent tuition',1,false);
  PERFORM becomuna_auth.publish_offering_price(paid_buyer_sess,repeat('e',64),paid_buyer,paid_delivery_version,
    gen_random_uuid(),0,'USD',NULL);
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  PERFORM becomuna_auth.publish_offering(sess,token,seller_op,gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),seller_delivery_version,'Distributor program','Local delivery','Independent tuition',1,false);
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),supplier_delivery_version,'Supplier program','Local delivery','Independent tuition',1,false);
  RESET ROLE;
  -- Existing lower-level deployment/class regression scaffolding only. Native
  -- qualification and deployment are separately exercised across API transactions.
  INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES
    (buyer_dep,buyer_op,buyer_delivery_version,'Free deployment','active'),(paid_dep,paid_op,paid_delivery_version,'Paid deployment','active'),
    (seller_dep,seller_op,seller_delivery_version,'Unlicensed deployment','active'),(supplier_dep,supplier_op,supplier_delivery_version,'Owned deployment','active');
  INSERT INTO classes(id,deployment_id,title,state,delivery_mode) VALUES
    (buyer_class,buyer_dep,'First class','active','onsite'),(second_class,buyer_dep,'Second class','active','onsite'),
    (paid_class,paid_dep,'Paid class','active','onsite'),(seller_class,seller_dep,'Unlicensed class','active','onsite'),
    (supplier_class,supplier_dep,'Owned class','active','onsite');
  -- Real enrollment commands consume each local offering's explicit tuition,
  -- never the source publisher's $100 institutional license price.
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  PERFORM becomuna_auth.set_registration_command(buyer_sess,repeat('d',64),buyer_class,gen_random_uuid(),true,'open',gen_random_uuid());
  SELECT * INTO result FROM becomuna_auth.enroll_class(buyer_sess,repeat('d',64),buyer_actor,buyer_class,buyer_enrollment,buyer_placement,'noncredit',NULL,NULL);
  IF result.class_enrollment_id IS DISTINCT FROM buyer_placement OR result.state<>'active' THEN RAISE EXCEPTION 'local learner enrollment mismatch'; END IF;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  PERFORM becomuna_auth.set_registration_command(paid_buyer_sess,repeat('e',64),paid_class,gen_random_uuid(),true,'open',gen_random_uuid());
  SELECT * INTO result FROM becomuna_auth.enroll_class(paid_buyer_sess,repeat('e',64),paid_buyer_actor,paid_class,paid_enrollment,paid_placement,'noncredit',NULL,NULL);
  IF result.class_enrollment_id IS DISTINCT FROM paid_placement OR result.state<>'active' THEN RAISE EXCEPTION 'sponsored local learner enrollment mismatch'; END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM class_enrollments WHERE id=buyer_placement AND state='active' AND credit_mode='noncredit')
    OR NOT EXISTS(SELECT 1 FROM class_enrollments WHERE id=paid_placement AND state='active' AND credit_mode='noncredit')
    OR (SELECT count(*) FROM entitlements WHERE offering_version_id IN (buyer_delivery_version,paid_delivery_version))<>0 THEN
    RAISE EXCEPTION 'local enrollment was not independently established'; END IF;
  INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
    (gen_random_uuid(),buyer_class,buyer_actor,'teacher',now()-interval '1 hour'),
    (gen_random_uuid(),paid_class,paid_buyer_actor,'teacher',now()-interval '1 hour');
  -- A legacy self-issued license is not evidence of marketplace acquisition.
  INSERT INTO content_licenses(id,course_version_id,licensee_id,valid_from,terms,status)
    VALUES(untrusted_license,cv,distributor,now(),'{}','active');
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.adopt_curriculum(sess,token,seller_class,cv,gen_random_uuid(),gen_random_uuid());
    RAISE EXCEPTION 'unlicensed institution adopted marketplace curriculum';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.adopt_curriculum(buyer_sess,repeat('d',64),paid_class,cv,gen_random_uuid(),gen_random_uuid());
    RAISE EXCEPTION 'cross-tenant adoption accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SELECT * INTO result FROM becomuna_auth.adopt_curriculum(buyer_sess,repeat('d',64),buyer_class,cv,buyer_adoption,buyer_link);
  IF result.adoption_id IS DISTINCT FROM buyer_adoption THEN RAISE EXCEPTION 'adoption receipt mismatch'; END IF;
  PERFORM becomuna_auth.adopt_curriculum(buyer_sess,repeat('d',64),buyer_class,cv,buyer_adoption,buyer_link);
  SELECT * INTO result FROM becomuna_auth.adopt_curriculum(buyer_sess,repeat('d',64),second_class,cv,gen_random_uuid(),second_link);
  IF result.adoption_id IS DISTINCT FROM buyer_adoption THEN RAISE EXCEPTION 'organization adoption not reused'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.my_class_curriculum(buyer_class))<>1
    OR (SELECT count(*) FROM becomuna_auth.my_class_curriculum(paid_class))<>0 THEN
    RAISE EXCEPTION 'licensed or foreign class read mismatch'; END IF;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  PERFORM becomuna_auth.adopt_curriculum(paid_buyer_sess,repeat('e',64),paid_class,cv,paid_adoption,paid_link);
  IF (SELECT count(*) FROM becomuna_auth.my_class_curriculum(paid_class))<>1 THEN RAISE EXCEPTION 'paid curriculum not readable'; END IF;
  PERFORM becomuna_auth.start_learner_study(paid_buyer_sess,repeat('e',64),paid_placement,paid_study,paid_client);
  paid_event_at:=clock_timestamp();
  PERFORM becomuna_auth.record_learner_activity(paid_buyer_sess,repeat('e',64),paid_study,paid_event,activity_id_new,'licensed-completion','completed',paid_event_at,'{}');
  IF becomuna_auth.complete_learner_activity(paid_buyer_sess,repeat('e',64),paid_study,activity_id_new,paid_completion) IS DISTINCT FROM paid_completion THEN
    RAISE EXCEPTION 'licensed completion receipt mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_class_curriculum(paid_class)
      WHERE activity_id=activity_id_new AND completed_at=paid_event_at) THEN
    RAISE EXCEPTION 'licensed completion not projected'; END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_learner_curriculum_file(paid_buyer_sess,repeat('e',64),paid_class,activity_id_new,asset_new) f
    WHERE f.organization_id=supplier AND f.class_organization_id=paid_buyer AND f.sha256=asset_digest)
    THEN RAISE EXCEPTION 'licensed cross-organization file not authorized'; END IF;
  RESET ROLE;
  BEGIN
    PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
    BEGIN
      SET LOCAL ROLE becomuna_app;
      PERFORM becomuna_auth.revoke_curriculum_distribution_right(sess,token,distributor,dist_grant);
      RESET ROLE;
      RAISE EXCEPTION 'grantee revoked supplier authorization';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
    SET LOCAL ROLE becomuna_app;
    PERFORM becomuna_auth.revoke_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,dist_grant);
    RESET ROLE;
    SET LOCAL ROLE becomuna_app;
    SELECT * INTO result FROM becomuna_auth.revoke_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,dist_grant);
    RESET ROLE;
    IF result.revoked_at IS NULL OR NOT EXISTS(SELECT 1 FROM asset_rights_grants WHERE id=dist_grant AND revoked_by=supplier_actor) THEN
      RAISE EXCEPTION 'revocation receipt mismatch'; END IF;
    SET LOCAL ROLE becomuna_app;
    SELECT * INTO result FROM becomuna_auth.grant_curriculum_distribution_right(supplier_sess,repeat('c',64),supplier,distributor,asset_new,dist_grant,mandate_end);
    RESET ROLE;
    IF result.revoked_at IS NULL THEN RAISE EXCEPTION 'revoked grant replay reactivated rights'; END IF;
    PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
    SET LOCAL ROLE becomuna_app;
    IF EXISTS(SELECT 1 FROM becomuna_auth.read_learner_curriculum_file(paid_buyer_sess,repeat('e',64),paid_class,activity_id_new,asset_new))
      THEN RAISE EXCEPTION 'revoked distribution grant still exposes file'; END IF;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE='PZ012',MESSAGE='rollback synthetic revocation';
  EXCEPTION WHEN SQLSTATE 'PZ012' THEN NULL; END;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_class_curriculum(paid_class)) THEN
    RAISE EXCEPTION 'other institution licensed class readable'; END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.read_learner_curriculum_file(buyer_sess,repeat('d',64),paid_class,activity_id_new,asset_new))
    THEN RAISE EXCEPTION 'foreign tenant file readable'; END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_learner_curriculum_file(buyer_sess,repeat('d',64),buyer_class,activity_id_new,asset_new))
    THEN RAISE EXCEPTION 'free licensed file not authorized'; END IF;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  PERFORM becomuna_auth.adopt_curriculum(supplier_sess,repeat('c',64),supplier_class,cv,gen_random_uuid(),gen_random_uuid());
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM course_adoptions WHERE id=buyer_adoption AND license_id=license)
    OR NOT EXISTS(SELECT 1 FROM course_adoptions WHERE id=paid_adoption AND license_id=paid_license)
    OR NOT EXISTS(SELECT 1 FROM course_adoptions WHERE operation_id=supplier_op AND license_id IS NULL)
    OR (SELECT count(*) FROM class_curriculum_adoptions WHERE adoption_id=buyer_adoption)<>2 THEN
    RAISE EXCEPTION 'persisted adoption lineage mismatch'; END IF;
  -- Test-only state transition; no refund policy or production writer inferred.
  UPDATE content_licenses SET status='revoked' WHERE id=license;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_class_curriculum(buyer_class)) THEN RAISE EXCEPTION 'revoked license remained readable'; END IF;
  BEGIN
    PERFORM becomuna_auth.adopt_curriculum(buyer_sess,repeat('d',64),buyer_class,cv,buyer_adoption,buyer_link);
    RAISE EXCEPTION 'revoked adoption replay accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  -- Actual accrual, review and projections run with the proposed restricted grant.
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.accrue_curriculum_supplier_payable(paid_buyer_sess,repeat('e',64),paid_order,payment,payable);
    RAISE EXCEPTION 'buyer accrued supplier payable';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  SELECT * INTO result FROM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,payable);
  IF result.amount IS DISTINCT FROM 70::numeric OR result.state IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'initial earnings mismatch'; END IF;
  PERFORM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,payable);
  BEGIN
    PERFORM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,gen_random_uuid());
    RAISE EXCEPTION 'duplicate payable accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  SELECT * INTO result FROM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'approve',70,approve_request);
  IF result.state<>'approved' OR result.amount<>70 OR result.review_id IS DISTINCT FROM approve_request THEN RAISE EXCEPTION 'approval receipt mismatch'; END IF;
  PERFORM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'approve',70,approve_request);
  BEGIN
    PERFORM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'approve',71,approve_request);
    RAISE EXCEPTION 'changed review replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(sess,token,distributor,50,NULL)
     WHERE payable_id=payable AND amount=70 AND expected_amount=70 AND net_collected=100 AND state='approved' AND NOT reconciliation_required)
    THEN RAISE EXCEPTION 'distributor approved payable projection mismatch'; END IF;
  PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(supplier_sess,repeat('c',64),supplier,50,NULL)
     WHERE payable_id=payable AND amount=70 AND state='approved' AND NOT reconciliation_required)
    THEN RAISE EXCEPTION 'supplier approved payable projection mismatch'; END IF;
  BEGIN
    PERFORM becomuna_auth.review_curriculum_supplier_payable(supplier_sess,repeat('c',64),supplier,paid_order,payment,payable,'approve',70,gen_random_uuid());
    RAISE EXCEPTION 'supplier approved its own payable';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(buyer_sess,repeat('d',64),buyer,50,NULL))
    THEN RAISE EXCEPTION 'buyer read private payable'; END IF;
  RESET ROLE;
  -- Synthetic provider evidence; real shared refund command.
  INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at) VALUES
    (partial_refund,payment,partial_refund::text,40,'settled',now());
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,partial_refund,partial_allocation,partial_request);
    RAISE EXCEPTION 'unverified refund reconciled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,refund_id,verified_at,event_kind,payload_digest,state) VALUES
    (gen_random_uuid(),'synthetic','fixture',partial_refund::text,partial_refund,now(),'refund.settled',repeat('a',64),'applied');
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.reconcile_personal_purchase_refund(paid_buyer_sess,repeat('e',64),paid_order,partial_refund,partial_allocation,partial_request);
    RAISE EXCEPTION 'buyer reconciled seller refund';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  BEGIN
    PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,free_order,partial_refund,partial_allocation,partial_request);
    RAISE EXCEPTION 'unrelated refund reconciled';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Organization finance permission must not escape the selected workspace.
  PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,partial_refund,partial_allocation,partial_request);
    RAISE EXCEPTION 'refund crossed selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_id',distributor::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  BEGIN
    PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,partial_refund,partial_allocation,partial_request);
    RAISE EXCEPTION 'refund escaped narrowed workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  SELECT * INTO result FROM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,partial_refund,partial_allocation,partial_request);
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  IF result.amount IS DISTINCT FROM 40::numeric OR result.allocated IS DISTINCT FROM 60::numeric THEN RAISE EXCEPTION 'partial refund balance mismatch'; END IF;
  PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,partial_refund,partial_allocation,partial_request);
  BEGIN
    PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,partial_refund,gen_random_uuid(),partial_request);
    RAISE EXCEPTION 'changed refund retry accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_class_curriculum(paid_class)) THEN RAISE EXCEPTION 'partial refund unexpectedly revoked access'; END IF;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  RESET ROLE;
  IF readback_rehearsal THEN
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(sess,token,distributor,paid_order,1,NULL)
      WHERE line_state='fulfilled' AND gross_allocated=100 AND refunded=40 AND net_allocated=60
        AND invoice_outstanding=40 AND license_id=paid_license AND license_effective AND NOT payment_ready) THEN
      RAISE EXCEPTION 'partial refund order recovery mismatch'; END IF;
    RESET ROLE;
  END IF;
  -- Paid-state guard regression only: simulate historical settlement in a
  -- disposable subtransaction. This is NOT a provider payout or a settlement
  -- command. The original approved/unpaid lifecycle resumes after rollback.
  BEGIN
    UPDATE partner_payables SET state='paid' WHERE id=payable AND state='approved';
    IF NOT FOUND THEN RAISE EXCEPTION 'paid-state fixture missing approval'; END IF;
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(sess,token,distributor,50,NULL)
      WHERE payable_id=payable AND state='paid' AND amount=70 AND expected_amount=42
        AND net_collected=60 AND reconciliation_required) THEN
      RAISE EXCEPTION 'post-settlement recovery discrepancy missing'; END IF;
    BEGIN
      PERFORM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,payable);
      RAISE EXCEPTION 'paid payable silently reduced';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'reconcile',42,gen_random_uuid());
      RAISE EXCEPTION 'unpaid correction rewrote paid settlement';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'approve',42,gen_random_uuid());
      RAISE EXCEPTION 'paid settlement reapproved';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(supplier_sess,repeat('c',64),supplier,50,NULL)
      WHERE payable_id=payable AND state='paid' AND amount=70 AND expected_amount=42 AND reconciliation_required) THEN
      RAISE EXCEPTION 'supplier recovery discrepancy missing'; END IF;
    PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
    IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(paid_buyer_sess,repeat('e',64),paid_buyer,50,NULL)
      WHERE payable_id=payable) THEN RAISE EXCEPTION 'buyer saw supplier settlement'; END IF;
    RESET ROLE;
    IF NOT EXISTS(SELECT 1 FROM partner_payables WHERE id=payable AND state='paid' AND amount=70)
      OR (SELECT count(*) FROM partner_payables WHERE payment_id=payment)<>1 THEN
      RAISE EXCEPTION 'historical paid amount changed'; END IF;
    RAISE EXCEPTION USING ERRCODE='PZ017',MESSAGE='rollback synthetic paid-state guard fixture';
  EXCEPTION WHEN SQLSTATE 'PZ017' THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM partner_payables WHERE id=payable AND state='approved' AND amount=70) THEN
    RAISE EXCEPTION 'paid-state guard fixture did not roll back'; END IF;
  -- An approved payable is historical evidence, not silently overwritten.
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,payable);
    RAISE EXCEPTION 'approved payable silently adjusted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_supplier_payables(sess,token,distributor,50,NULL)
     WHERE payable_id=payable AND amount=70 AND expected_amount=42 AND net_collected=60 AND reconciliation_required)
    THEN RAISE EXCEPTION 'refund discrepancy not projected'; END IF;
  BEGIN
    PERFORM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'reconcile',70,gen_random_uuid());
    RAISE EXCEPTION 'stale expected correction accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT * INTO result FROM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'reconcile',42,correction_request);
  IF result.amount<>42 OR result.state<>'pending' OR result.review_id IS DISTINCT FROM correction_request THEN
    RAISE EXCEPTION 'explicit refund correction mismatch'; END IF;
  PERFORM becomuna_auth.review_curriculum_supplier_payable(sess,token,distributor,paid_order,payment,payable,'reconcile',42,correction_request);
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM audit_events WHERE id=approve_request AND object_id=payable
     AND action='curriculum_payable.approve' AND details->'result' @> '{"amount":70,"state":"approved"}')
    OR NOT EXISTS(SELECT 1 FROM audit_events WHERE id=correction_request AND object_id=payable
     AND action='curriculum_payable.reconcile' AND details->'previous' @> '{"amount":70,"state":"approved"}'
     AND details->'result' @> '{"amount":42,"state":"pending"}') THEN
    RAISE EXCEPTION 'payable review audit lineage missing'; END IF;
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,payable);
  IF result.amount IS DISTINCT FROM 42::numeric OR result.state IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'partial refund earnings mismatch'; END IF;
  RESET ROLE;
  INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at) VALUES(final_refund,payment,final_refund::text,60,'settled',now());
  INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,refund_id,verified_at,event_kind,payload_digest,state) VALUES
    (gen_random_uuid(),'synthetic','fixture',final_refund::text,final_refund,now(),'refund.settled',repeat('b',64),'applied');
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,final_refund,final_allocation,final_request);
  IF result.amount IS DISTINCT FROM 60::numeric OR result.allocated IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'full reversal balance mismatch'; END IF;
  PERFORM becomuna_auth.reconcile_personal_purchase_refund(sess,token,paid_order,final_refund,final_allocation,final_request);
  PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_class_curriculum(paid_class)) OR EXISTS(SELECT 1 FROM becomuna_auth.read_learner_curriculum_file(paid_buyer_sess,repeat('e',64),paid_class,activity_id_new,asset_new)) THEN RAISE EXCEPTION 'refunded curriculum remained readable'; END IF;
  -- Replay the previously accepted evidence, but do not accept new events
  -- even when the client supplies a timestamp from before the refund.
  IF becomuna_auth.record_learner_activity(paid_buyer_sess,repeat('e',64),paid_study,paid_event,activity_id_new,'licensed-completion','completed',paid_event_at,'{}') IS DISTINCT FROM paid_event
    OR becomuna_auth.complete_learner_activity(paid_buyer_sess,repeat('e',64),paid_study,activity_id_new,paid_completion) IS DISTINCT FROM paid_completion THEN
    RAISE EXCEPTION 'historical completion replay lost'; END IF;
  BEGIN
    PERFORM becomuna_auth.record_learner_activity(paid_buyer_sess,repeat('e',64),paid_study,gen_random_uuid(),activity_id_new,'after-refund','completed',paid_event_at,'{}');
    RAISE EXCEPTION 'refunded curriculum accepted new learning evidence';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  IF (SELECT count(*) FROM learner_activity_events WHERE study_session_id=paid_study)<>1
    OR NOT EXISTS(SELECT 1 FROM activity_completions WHERE id=paid_completion
      AND class_enrollment_id=paid_placement AND activity_id=activity_id_new AND completed_at=paid_event_at) THEN
    RAISE EXCEPTION 'refunded curriculum altered historical learning evidence'; END IF;
  SET LOCAL ROLE becomuna_app;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_acquired_curriculum(paid_buyer_sess,repeat('e',64),paid_buyer,50,NULL) WHERE license_id=paid_license AND NOT license_effective AND fulfillment_state='refunded')
    THEN RAISE EXCEPTION 'refunded license history missing or active'; END IF;
    RESET ROLE;
  PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  SET LOCAL ROLE becomuna_app;
  SELECT * INTO result FROM becomuna_auth.accrue_curriculum_supplier_payable(sess,token,paid_order,payment,payable);
  RESET ROLE;
  IF result.amount IS DISTINCT FROM 0::numeric OR result.state IS DISTINCT FROM 'cancelled'
    OR (SELECT count(*) FROM partner_payables WHERE payment_id=payment)<>1 THEN RAISE EXCEPTION 'full refund earnings mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM purchase_fulfillments pf JOIN content_licenses cl ON cl.id=pf.content_license_id JOIN purchase_order_lines pl ON pl.id=pf.line_id WHERE pf.id=paid_fulfillment AND pf.state='refunded' AND cl.status='revoked' AND pl.state='refunded')
    OR (SELECT count(*) FROM payment_line_allocations WHERE refund_id IN (partial_refund,final_refund))<>2 THEN
    RAISE EXCEPTION 'full reversal lineage mismatch';
  END IF;
  IF readback_rehearsal THEN
    PERFORM set_config('becomuna.actor_person_id',paid_buyer_actor::text,true);
    SET LOCAL ROLE becomuna_app;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_purchases(paid_buyer_sess,repeat('e',64),paid_buyer,paid_order,1,NULL)
      WHERE order_state='completed' AND line_state='refunded' AND gross_allocated=100 AND refunded=100
        AND net_allocated=0 AND invoice_outstanding=100 AND license_id=paid_license
        AND license_status='revoked' AND fulfillment_state='refunded' AND NOT license_effective AND NOT payment_ready) THEN
      RAISE EXCEPTION 'refunded order history or balance mismatch'; END IF;
    RESET ROLE;
    PERFORM set_config('becomuna.actor_person_id',seller_actor::text,true);
  END IF;
  -- All curriculum and offering records in this increment originate in native commands.
  DECLARE
    nc uuid:=gen_random_uuid(); nv uuid:=gen_random_uuid();
    nc2 uuid:=gen_random_uuid(); nv2 uuid:=gen_random_uuid();
    np uuid:=gen_random_uuid(); npv uuid:=gen_random_uuid();
    nof uuid:=gen_random_uuid(); nov uuid:=gen_random_uuid(); content jsonb;
    price_zero uuid:=gen_random_uuid(); price_paid_native uuid:=gen_random_uuid();
    price_scheduled uuid:=gen_random_uuid(); price_end timestamptz:=now()+interval '2 days';
    price_start timestamptz:=now()+interval '1 day';
  BEGIN
    IF NOT activation_rehearsal THEN
      GRANT EXECUTE ON FUNCTION becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]) TO becomuna_app;
    END IF;
    IF NOT activation_rehearsal THEN
      GRANT EXECUTE ON FUNCTION becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz),
        becomuna_auth.retire_offering_price(uuid,text,uuid,uuid,uuid,timestamptz),
        becomuna_auth.list_offering_prices(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
    END IF;
    IF has_function_privilege('becomuna_app','becomuna_auth.require_offering_price_owner(uuid,text,uuid,uuid)','EXECUTE') THEN
      RAISE EXCEPTION 'private price authority exposed';
    END IF;
    -- Business prices originate in commands.
    SET LOCAL ROLE becomuna_app;
    PERFORM set_config('becomuna.actor_person_id',supplier_actor::text,true);
    PERFORM set_config('becomuna.workspace_organization_id',supplier::text,true);
    PERFORM set_config('becomuna.workspace_organization_wide','true',true);
    content:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Unit','lessons',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Lesson','activities',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Practice','kind','practice'))))));
    PERFORM becomuna_auth.author_curriculum(supplier_sess,repeat('c',64),supplier_op,nc,nv,'Native curriculum','NATIVE-'||nc::text,1,content);
    BEGIN
      PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Native program','Native offering','Description',1,false,ARRAY[nv]);
      RAISE EXCEPTION 'draft curriculum packaged';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM becomuna_auth.review_curriculum(supplier_sess,repeat('c',64),supplier_op,nv,gen_random_uuid(),'approved','native-review');
    PERFORM becomuna_auth.publish_curriculum(supplier_sess,repeat('c',64),supplier_op,nv,gen_random_uuid());
    content:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Unit','lessons',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Lesson','activities',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Practice','kind','practice'))))));
    PERFORM becomuna_auth.author_curriculum(supplier_sess,repeat('c',64),supplier_op,nc2,nv2,'Second curriculum','NATIVE-'||nc2::text,1,content);
    PERFORM becomuna_auth.review_curriculum(supplier_sess,repeat('c',64),supplier_op,nv2,gen_random_uuid(),'approved','native-review-2');
    PERFORM becomuna_auth.publish_curriculum(supplier_sess,repeat('c',64),supplier_op,nv2,gen_random_uuid());
    SELECT * INTO result FROM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,np,npv,nof,nov,'Native program','Native offering','Description',1,false,ARRAY[nv,nv2]);
    IF result.offering_version_id IS DISTINCT FROM nov OR result.version_state<>'published' THEN RAISE EXCEPTION 'publication receipt mismatch'; END IF;
    PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,np,npv,nof,nov,'Native program','Native offering','Description',1,false,ARRAY[nv,nv2]);
    BEGIN
      PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,np,npv,nof,nov,'Native program','Native offering','Description',1,false);
      RAISE EXCEPTION 'legacy retry omitted pinned curriculum';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    DECLARE
      lp uuid:=gen_random_uuid(); lpv uuid:=gen_random_uuid();
      lo uuid:=gen_random_uuid(); lov uuid:=gen_random_uuid();
    BEGIN
      PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,lp,lpv,lo,lov,'Legacy program','Legacy offering','Description',1,false);
      PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,lp,lpv,lo,lov,'Legacy program','Legacy offering','Description',1,false);
      BEGIN
        PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,lp,lpv,lo,lov,'Legacy program','Legacy offering','Description',1,false,ARRAY[nv]);
        RAISE EXCEPTION 'legacy published offering retrofitted';
      EXCEPTION WHEN unique_violation THEN NULL; END;
    END;
    BEGIN
      PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,np,npv,nof,nov,'Native program','Native offering','Description',1,false,ARRAY[nv2,nv]);
      RAISE EXCEPTION 'changed ordered pins accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.publish_offering(supplier_sess,repeat('c',64),supplier_op,np,npv,nof,nov,'Native program','Native offering','Description',1,false,ARRAY[nv,nv]);
      RAISE EXCEPTION 'duplicate pins accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- Native price publication on the offering just published by the business command.
    SELECT * INTO result FROM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_zero,0,'USD',NULL);
    IF result.price_id IS DISTINCT FROM price_zero OR result.amount<>0 OR result.valid_to IS NOT NULL THEN
      RAISE EXCEPTION 'free price receipt mismatch'; END IF;
    PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_paid_native,100,'USD',NULL);
    PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_paid_native,100,'USD',NULL);
    PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_scheduled,120,'USD',price_start);
    BEGIN
      PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_paid_native,101,'USD',NULL);
      RAISE EXCEPTION 'price overwritten on replay';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,gen_random_uuid(),1.001,'USD',NULL);
      RAISE EXCEPTION 'excess currency precision accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,gen_random_uuid(),1,'ZZZ',NULL);
      RAISE EXCEPTION 'unknown currency accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,gen_random_uuid(),-1,'USD',NULL);
      RAISE EXCEPTION 'negative price accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SELECT * INTO result FROM becomuna_auth.retire_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_paid_native,price_end);
    IF result.amount<>100 OR result.valid_to IS DISTINCT FROM price_end THEN RAISE EXCEPTION 'price retirement receipt mismatch'; END IF;
    PERFORM becomuna_auth.retire_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_paid_native,price_end);
    BEGIN
      PERFORM becomuna_auth.retire_offering_price(supplier_sess,repeat('c',64),supplier,nov,price_paid_native,price_end+interval '1 day');
      RAISE EXCEPTION 'price retirement rewritten';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    IF (SELECT count(*) FROM becomuna_auth.list_offering_prices(supplier_sess,repeat('c',64),supplier,nov,100,NULL))<>3 THEN
      RAISE EXCEPTION 'price inventory incomplete'; END IF;
    SELECT * INTO result FROM becomuna_auth.list_offering_prices(supplier_sess,repeat('c',64),supplier,nov,1,NULL);
    IF (SELECT count(*) FROM becomuna_auth.list_offering_prices(supplier_sess,repeat('c',64),supplier,nov,100,result.price_id))<>2 THEN
      RAISE EXCEPTION 'price pagination mismatch'; END IF;
    PERFORM set_config('becomuna.workspace_organization_wide','false',true);
    BEGIN
      PERFORM becomuna_auth.publish_offering_price(supplier_sess,repeat('c',64),supplier,nov,gen_random_uuid(),1,'USD',NULL);
      RAISE EXCEPTION 'narrow workspace published price';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.workspace_organization_wide','true',true);
    PERFORM set_config('becomuna.actor_person_id',buyer_actor::text,true);
    PERFORM set_config('becomuna.workspace_organization_id',buyer::text,true);
    BEGIN
      PERFORM becomuna_auth.list_offering_prices(buyer_sess,repeat('d',64),buyer,nov,100,NULL);
      RAISE EXCEPTION 'foreign price inventory exposed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.publish_offering_price(buyer_sess,repeat('d',64),buyer,nov,gen_random_uuid(),1,'USD',NULL);
      RAISE EXCEPTION 'foreign price published';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.retire_offering_price(buyer_sess,repeat('d',64),buyer,nov,price_paid_native,price_end);
      RAISE EXCEPTION 'foreign price retired';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.publish_offering(buyer_sess,repeat('d',64),buyer_op,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Native program','Native offering','Description',1,false,ARRAY[nv]);
      RAISE EXCEPTION 'foreign curriculum packaged';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RESET ROLE;
    IF (SELECT array_agg(course_version_id ORDER BY position) FROM offering_courses WHERE offering_version_id=nov) IS DISTINCT FROM ARRAY[nv,nv2]
      OR (SELECT count(*) FROM offering_courses WHERE offering_version_id=nov AND required)<>2 THEN
      RAISE EXCEPTION 'native offering persistence mismatch';
    END IF;
    IF (SELECT count(*) FROM prices WHERE offering_version_id=nov)<>3
      OR NOT EXISTS(SELECT 1 FROM prices WHERE id=price_paid_native AND amount=100 AND valid_to=price_end)
      OR NOT EXISTS(SELECT 1 FROM prices WHERE id=price_scheduled AND amount=120 AND valid_from=price_start) THEN
      RAISE EXCEPTION 'native price persistence mismatch'; END IF;
  END;
END
$scenario$;
ROLLBACK;
