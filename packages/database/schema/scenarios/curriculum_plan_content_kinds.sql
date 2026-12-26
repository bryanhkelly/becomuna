-- 0185: a planned guide placed in a reading activity can be loaded.
-- A presentation placed in a reading activity stays unloadable. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $scenario$
DECLARE
  publisher uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid();
  role_id_new uuid:=gen_random_uuid();
  scope_id_new uuid:=gen_random_uuid();
  operation_id_new uuid:=gen_random_uuid();
  sess uuid:=gen_random_uuid();
  account_id_new uuid:=gen_random_uuid();
  self_grant uuid:=gen_random_uuid();
  source_asset uuid:=gen_random_uuid();
  rights_grant uuid:=gen_random_uuid();
  source_digest text:=repeat('a',64);
  import_id_new uuid:=gen_random_uuid();
  course_one uuid:=gen_random_uuid();
  version_one uuid:=gen_random_uuid();
  batch_asset uuid:=gen_random_uuid();
  batch_grant uuid:=gen_random_uuid();
  guide_asset uuid:=gen_random_uuid();
  guide_grant uuid:=gen_random_uuid();
  batch_import uuid:=gen_random_uuid();
  activity_id uuid:=gen_random_uuid();
  plan jsonb;
  compiled jsonb;
  batch jsonb;
  result jsonb;
BEGIN
  IF becomuna_auth.curriculum_plan_kind_loadable('guide') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_content_type_allowed('guide','application/pdf') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_placement_accepts('reading','guide') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_placement_accepts('reading','presentation') IS NOT FALSE
    OR becomuna_auth.curriculum_plan_content_type_allowed('reading','application/pdf') IS NOT TRUE THEN
    RAISE EXCEPTION 'content kind rules mismatch';
  END IF;
  INSERT INTO organizations(id,name,status) VALUES (publisher,'Guide publisher','active');
  INSERT INTO persons(id,given_name,family_name,status) VALUES (actor,'Guide','Author','active');
  INSERT INTO entity_refs(id,organization_id,kind) VALUES (scope_id_new,publisher,'organization');
  PERFORM becomuna_auth.ensure_permission('write_catalog');
  INSERT INTO roles(id,code,name) VALUES (role_id_new,'guide_fixture_'||role_id_new::text,'Catalog fixture');
  INSERT INTO role_permissions(id,role_id,permission_id)
    SELECT gen_random_uuid(),role_id_new,id FROM permissions WHERE code='write_catalog';
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
    VALUES (gen_random_uuid(),actor,role_id_new,scope_id_new,now()-interval '1 hour');
  INSERT INTO operations(id,operator_id,name,kind,status)
    VALUES (operation_id_new,publisher,'Guide fixture','adult_learning','active');
  INSERT INTO entity_refs(id,operation_id,kind) VALUES (gen_random_uuid(),operation_id_new,'operation');
  INSERT INTO accounts(id,status) VALUES (account_id_new,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
    VALUES (self_grant,account_id_new,actor,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
    VALUES (sess,account_id_new,repeat('b',64),now()+interval '1 hour',actor,self_grant,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
    VALUES (gen_random_uuid(),sess,account_id_new,actor,self_grant,'self','self',now()-interval '1 minute');
  INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
    (source_asset,publisher,'synthetic/guide-plan/'||source_asset::text,'application/json',source_digest,'restricted'),
    (batch_asset,publisher,'synthetic/guide-batch/'||batch_asset::text,'application/json',repeat('e',64),'restricted'),
    (guide_asset,publisher,'synthetic/guide/'||guide_asset::text,'application/pdf',repeat('f',64),'restricted');
  INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES
    (rights_grant,source_asset,publisher,'instruction',now()-interval '1 minute'),
    (batch_grant,batch_asset,publisher,'instruction',now()-interval '1 minute'),
    (guide_grant,guide_asset,publisher,'instruction',now()-interval '1 minute');
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,
    content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,
    scan_provider,scan_reference,activated_at)
  VALUES
    (source_asset,publisher,operation_id_new,actor,'application/json',100,source_digest,
      'verified',now()+interval '1 hour',now(),source_asset,'synthetic','guide-source',now()),
    (batch_asset,publisher,operation_id_new,actor,'application/json',100,repeat('e',64),
      'verified',now()+interval '1 hour',now(),batch_asset,'synthetic','guide-batch',now()),
    (guide_asset,publisher,operation_id_new,actor,'application/pdf',1024,repeat('f',64),
      'verified',now()+interval '1 hour',now(),guide_asset,'synthetic','guide-file',now());
  plan:='{"schemaVersion":"curriculum-plan/v1","packageKey":"guide-plan","revision":1,"title":"Guide plan","assets":[{"key":"guide","title":"Leader guide","kind":"guide"},{"key":"slides","title":"Slides","kind":"presentation"}],"courses":[{"key":"one","title":"First"}]}'::jsonb;
  compiled:=jsonb_build_object('packageKey','guide-plan','revision',1,
    'planDigest',repeat('d',64),'structurallyComplete',true,'persisted',false,
    'publicationAuthorized',false,'candidates',jsonb_build_array(jsonb_build_object(
      'externalKey','one','courseId',course_one,'courseVersionId',version_one,
      'title','First','code','GUIDE-'||course_one::text,'revision',1,
      'units',jsonb_build_array(jsonb_build_object(
        'externalKey','module','id',gen_random_uuid(),'title','Module',
        'lessons',jsonb_build_array(jsonb_build_object(
          'externalKey','lesson','id',gen_random_uuid(),'title','Lesson',
          'activities',jsonb_build_array(jsonb_build_object(
            'externalKey','read','id',activity_id,'title','Reading','kind','reading',
            'assetId',NULL::uuid,'linkId',NULL::uuid,
            'plannedAssetKeys',jsonb_build_array('guide','slides'))))))))));
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,compiled);
  result:=becomuna_auth.read_curriculum_plan(sess,repeat('b',64),operation_id_new,import_id_new);
  IF result#>>'{inventory,0,assetKey}' IS DISTINCT FROM 'guide'
    OR result#>>'{inventory,0,loadable}' IS DISTINCT FROM 'true'
    OR result#>>'{inventory,1,assetKey}' IS DISTINCT FROM 'slides'
    OR result#>>'{inventory,1,loadable}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'guide and presentation loadability mismatch: %', result->'inventory';
  END IF;
  batch:=jsonb_build_object('schemaVersion','curriculum-content-batch/v1',
    'packageKey','guide-plan','planRevision',1,'planDigest',repeat('d',64),'batchKey','guide',
    'assets',jsonb_build_array(jsonb_build_object('assetKey','guide','kind','guide',
      'assetId',guide_asset,'digest',repeat('f',64),'rightsGrantId',guide_grant)));
  PERFORM becomuna_auth.fulfill_curriculum_content(
    sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
  result:=becomuna_auth.read_curriculum_plan(sess,repeat('b',64),operation_id_new,import_id_new);
  IF result#>>'{inventory,0,receiptPresent}' IS DISTINCT FROM 'true'
    OR result#>>'{inventory,0,nativePlacementComplete}' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'loaded guide was not placed';
  END IF;
  RESET ROLE;
  IF NOT EXISTS (SELECT 1 FROM activity_assets WHERE asset_id=guide_asset) THEN
    RAISE EXCEPTION 'guide was not linked to the reading activity';
  END IF;
END
$scenario$;
ROLLBACK;
