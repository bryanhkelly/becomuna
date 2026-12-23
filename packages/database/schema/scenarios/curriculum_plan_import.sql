-- 0180-curriculum-plan-import: plan import, content loading, readback and
-- denials, as the application role. Fixtures and mutations all roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $scenario$
DECLARE
  publisher uuid:=gen_random_uuid();
  foreign_org uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid();
  foreign_actor uuid:=gen_random_uuid();
  role_id_new uuid:=gen_random_uuid();
  scope_id_new uuid:=gen_random_uuid();
  foreign_scope uuid:=gen_random_uuid();
  operation_id_new uuid:=gen_random_uuid();
  foreign_operation uuid:=gen_random_uuid();
  sess uuid:=gen_random_uuid();
  foreign_sess uuid:=gen_random_uuid();
  account_id_new uuid;
  self_grant uuid;
  principal record;
  source_asset uuid:=gen_random_uuid();
  rights_grant uuid:=gen_random_uuid();
  source_digest text:=repeat('a',64);
  import_id_new uuid:=gen_random_uuid();
  course_one uuid:=gen_random_uuid();
  course_two uuid:=gen_random_uuid();
  version_one uuid:=gen_random_uuid();
  version_two uuid:=gen_random_uuid();
  batch_asset uuid:=gen_random_uuid();
  batch_grant uuid:=gen_random_uuid();
  reading_asset uuid:=gen_random_uuid();
  reading_grant uuid:=gen_random_uuid();
  batch_import uuid:=gen_random_uuid();
  batch jsonb;
  plan jsonb;
  compiled jsonb;
  candidate jsonb;
  result jsonb;
  i integer;
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.require_curriculum_managed_assets(uuid,jsonb)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.curriculum_plan_placements(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.guard_curriculum_plan_scaffold_release()','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.scaffold_curriculum_plan(uuid,text,uuid,uuid,uuid,text,uuid,jsonb,jsonb)','EXECUTE')
    OR has_table_privilege('becomuna_app','public.curriculum_imports','INSERT') THEN
    RAISE EXCEPTION 'internal curriculum import helper or table exposed';
  END IF;
  INSERT INTO organizations(id,name,status) VALUES
    (publisher,'Synthetic curriculum publisher','active'),
    (foreign_org,'Synthetic unrelated publisher','active');
  INSERT INTO persons(id,given_name,family_name,status) VALUES
    (actor,'Curriculum','Author','active'),(foreign_actor,'Other','Author','active');
  INSERT INTO entity_refs(id,organization_id,kind) VALUES
    (scope_id_new,publisher,'organization'),(foreign_scope,foreign_org,'organization');
  INSERT INTO roles(id,code,name) VALUES(role_id_new,'scaffold_fixture_'||role_id_new::text,'Catalog fixture');
  INSERT INTO role_permissions(id,role_id,permission_id)
    SELECT gen_random_uuid(),role_id_new,id FROM permissions WHERE code='write_catalog';
  IF NOT FOUND THEN RAISE EXCEPTION 'missing native catalog permission'; END IF;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
    (gen_random_uuid(),actor,role_id_new,scope_id_new,now()-interval '1 hour'),
    (gen_random_uuid(),foreign_actor,role_id_new,foreign_scope,now()-interval '1 hour');
  INSERT INTO operations(id,operator_id,name,kind,status) VALUES
    (operation_id_new,publisher,'Curriculum fixture','adult_learning','active'),
    (foreign_operation,foreign_org,'Foreign fixture','adult_learning','active');
  INSERT INTO entity_refs(id,operation_id,kind) VALUES
    (gen_random_uuid(),operation_id_new,'operation'),
    (gen_random_uuid(),foreign_operation,'operation');
  FOR principal IN SELECT * FROM (VALUES
    (actor,sess,repeat('b',64)),(foreign_actor,foreign_sess,repeat('c',64))
  ) AS f(person_id,session_id,digest) LOOP
    account_id_new:=gen_random_uuid(); self_grant:=gen_random_uuid();
    INSERT INTO accounts(id,status) VALUES(account_id_new,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self_grant,account_id_new,principal.person_id,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(principal.session_id,account_id_new,principal.digest,now()+interval '1 hour',principal.person_id,self_grant,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),principal.session_id,account_id_new,principal.person_id,self_grant,'self','self',now()-interval '1 minute');
  END LOOP;
  -- SQL-boundary synthetic source and grant; not evidence of Files upload.
  INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
    VALUES(source_asset,publisher,'synthetic/scaffold-plan/'||source_asset::text,'application/json',source_digest,'restricted');
  INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from)
    VALUES(rights_grant,source_asset,publisher,'instruction',now()-interval '1 minute');
  INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
    (batch_asset,publisher,'synthetic/batch/'||batch_asset::text,'application/json',repeat('e',64),'restricted'),
    (reading_asset,publisher,'synthetic/reading/'||reading_asset::text,'application/pdf',repeat('f',64),'restricted');
  INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES
    (batch_grant,batch_asset,publisher,'instruction',now()-interval '1 minute'),
    (reading_grant,reading_asset,publisher,'instruction',now()-interval '1 minute');
  plan:='{"schemaVersion":"curriculum-plan/v1","packageKey":"synthetic","revision":1,"title":"Synthetic plan","assets":[{"key":"reading","title":"Reading","kind":"reading"},{"key":"video","title":"Video","kind":"video"}],"courses":[{"key":"one","title":"First"},{"key":"two","title":"Second"}]}'::jsonb;
  compiled:=jsonb_build_object('packageKey','synthetic','revision',1,
    'planDigest',repeat('d',64),'structurallyComplete',true,'persisted',false,
    'publicationAuthorized',false,'candidates','[]'::jsonb);
  FOR i IN 1..2 LOOP
    candidate:=jsonb_build_object(
      'externalKey',CASE WHEN i=1 THEN 'one' ELSE 'two' END,
      'courseId',CASE WHEN i=1 THEN course_one ELSE course_two END,
      'courseVersionId',CASE WHEN i=1 THEN version_one ELSE version_two END,
      'title',CASE WHEN i=1 THEN 'First' ELSE 'Second' END,
      'code','SCAFFOLD-'||(CASE WHEN i=1 THEN course_one ELSE course_two END)::text,
      'revision',1,'units',jsonb_build_array(jsonb_build_object(
        'externalKey','module','id',gen_random_uuid(),'title','Module',
        'lessons',jsonb_build_array(jsonb_build_object(
          'externalKey','lesson','id',gen_random_uuid(),'title','Lesson',
          'activities',jsonb_build_array(jsonb_build_object(
            'externalKey','read','id',gen_random_uuid(),'title','Reading','kind','reading',
            'assetId',NULL::uuid,'linkId',NULL::uuid,'plannedAssetKeys',jsonb_build_array('reading'))))))));
    compiled:=jsonb_set(compiled,'{candidates}',(compiled->'candidates')||jsonb_build_array(candidate));
  END LOOP;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  BEGIN
    PERFORM becomuna_auth.scaffold_curriculum_plan(
      sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,compiled);
    RAISE EXCEPTION 'unmanaged plan source accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  -- Synthetic activated-upload metadata exercises the database boundary only.
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,
    content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,
    scan_provider,scan_reference,activated_at)
  VALUES
    (source_asset,publisher,operation_id_new,actor,'application/json',100,source_digest,
      'verified',now()+interval '1 hour',now(),source_asset,'synthetic','fixture-source',now()),
    (batch_asset,publisher,operation_id_new,actor,'application/json',100,repeat('e',64),
      'verified',now()+interval '1 hour',now(),batch_asset,'synthetic','fixture-batch',now());
  SET LOCAL ROLE becomuna_app;
  -- A failure in the second course must roll back the first and the report.
  BEGIN
    PERFORM becomuna_auth.scaffold_curriculum_plan(
      sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,
      jsonb_set(compiled,'{candidates,1,courseId}',to_jsonb(course_one)));
    RAISE EXCEPTION 'partial conflicting package accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM curriculum_imports WHERE id=import_id_new)
    OR EXISTS(SELECT 1 FROM courses WHERE id=course_one)
    OR EXISTS(SELECT 1 FROM course_versions WHERE id=version_one) THEN
    RAISE EXCEPTION 'failed package left partial native records';
  END IF;
  SET LOCAL ROLE becomuna_app;
  result:=becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,compiled);
  IF result->>'importId' IS DISTINCT FROM import_id_new::text OR result->>'replayed' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'scaffold receipt mismatch';
  END IF;
  result:=becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,gen_random_uuid(),source_asset,source_digest,rights_grant,plan,compiled);
  IF result->>'importId' IS DISTINCT FROM import_id_new::text OR result->>'replayed' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'exact replay did not recover original receipt';
  END IF;
  BEGIN
    PERFORM becomuna_auth.scaffold_curriculum_plan(
      sess,repeat('b',64),operation_id_new,gen_random_uuid(),source_asset,source_digest,rights_grant,
      jsonb_set(plan,'{title}','"Changed"'),compiled);
    RAISE EXCEPTION 'conflicting replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.scaffold_curriculum_plan(
      sess,repeat('b',64),operation_id_new,gen_random_uuid(),source_asset,repeat('f',64),rights_grant,plan,compiled);
    RAISE EXCEPTION 'wrong source digest accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',foreign_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',foreign_org::text,true);
  BEGIN
    PERFORM becomuna_auth.scaffold_curriculum_plan(
      foreign_sess,repeat('c',64),foreign_operation,gen_random_uuid(),source_asset,source_digest,rights_grant,plan,compiled);
    RAISE EXCEPTION 'foreign source accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  IF (SELECT count(*) FROM curriculum_imports WHERE owner_id=publisher AND format='curriculum-plan/v1')<>1
    OR (SELECT count(*) FROM curriculum_external_refs WHERE import_id=import_id_new)<>6
    OR (SELECT count(*) FROM course_versions WHERE id IN(version_one,version_two) AND state='draft')<>2
    OR (SELECT count(*) FROM domain_events WHERE aggregate_id=import_id_new AND event_kind='curriculum_plan.scaffolded')<>1 THEN
    RAISE EXCEPTION 'persisted scaffold or replay evidence mismatch';
  END IF;
  BEGIN
    UPDATE course_versions SET state='published',published_at=now() WHERE id=version_one;
    RAISE EXCEPTION 'unfulfilled import published';
  EXCEPTION WHEN check_violation THEN NULL; END;
  batch:=jsonb_build_object('schemaVersion','curriculum-content-batch/v1',
    'packageKey','synthetic','planRevision',1,'planDigest',repeat('d',64),'batchKey','first',
    'assets',jsonb_build_array(jsonb_build_object('assetKey','reading','kind','reading',
      'assetId',reading_asset,'digest',repeat('f',64),'rightsGrantId',reading_grant)));
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  BEGIN
    PERFORM becomuna_auth.fulfill_curriculum_content(
      sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
    RAISE EXCEPTION 'unmanaged content accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,
    content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,
    scan_provider,scan_reference,activated_at)
  VALUES(reading_asset,publisher,operation_id_new,actor,'application/pdf',1024,repeat('f',64),
    'verified',now()+interval '1 hour',now(),reading_asset,'synthetic','fixture-reading',now());
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM becomuna_auth.fulfill_curriculum_content(
      sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,
      jsonb_set(batch,'{assets,0,kind}','"video"'));
    RAISE EXCEPTION 'mismatched planned kind accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  result:=becomuna_auth.read_curriculum_plan(sess,repeat('b',64),operation_id_new,import_id_new);
  IF result#>>'{inventory,0,loadable}' IS DISTINCT FROM 'true'
    OR result#>>'{inventory,0,receiptPresent}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'planned reading is not offered for loading';
  END IF;
  -- A missing native mapping must reject the entire batch, not link just one course.
  RESET ROLE;
  BEGIN
    DELETE FROM curriculum_external_refs WHERE import_id=import_id_new
      AND external_key='course/two/module/module/lesson/lesson/activity/read';
    IF NOT FOUND THEN RAISE EXCEPTION 'missing test placement'; END IF;
    SET LOCAL ROLE becomuna_app;
    BEGIN
      PERFORM becomuna_auth.fulfill_curriculum_content(
        sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
      RAISE EXCEPTION 'partial placement accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RESET ROLE;
    IF EXISTS(SELECT 1 FROM curriculum_imports WHERE id=batch_import)
      OR EXISTS(SELECT 1 FROM activity_assets WHERE asset_id=reading_asset) THEN
      RAISE EXCEPTION 'partial batch persisted';
    END IF;
    -- Roll back the deliberate mapping deletion only.
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='restore test placement';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
  SET LOCAL ROLE becomuna_app;
  result:=becomuna_auth.fulfill_curriculum_content(
    sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
  IF result->>'linkedCount' IS DISTINCT FROM '2' OR result->>'replayed' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'shared asset fulfillment did not link both placements';
  END IF;
  result:=becomuna_auth.fulfill_curriculum_content(
    sess,repeat('b',64),operation_id_new,import_id_new,gen_random_uuid(),batch_asset,repeat('e',64),batch_grant,batch);
  IF result->>'importId' IS DISTINCT FROM batch_import::text OR result->>'replayed' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'batch replay did not recover original receipt';
  END IF;
  BEGIN
    PERFORM becomuna_auth.fulfill_curriculum_content(
      sess,repeat('b',64),operation_id_new,import_id_new,gen_random_uuid(),batch_asset,repeat('e',64),batch_grant,
      jsonb_set(batch,'{batchKey}','"replacement"'));
    RAISE EXCEPTION 'already fulfilled requirement overwritten';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  result:=becomuna_auth.read_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new);
  IF result->>'sourceRightsCurrent' IS DISTINCT FROM 'true'
    OR result->>'publicationAuthorized' IS DISTINCT FROM 'false'
    OR result#>>'{inventory,0,expectedPlacements}' IS DISTINCT FROM '2'
    OR result#>>'{inventory,0,linkedPlacements}' IS DISTINCT FROM '2'
    OR result#>>'{inventory,0,nativePlacementComplete}' IS DISTINCT FROM 'true'
    OR result#>>'{inventory,0,managedActivationVerified}' IS DISTINCT FROM 'true'
    OR result#>>'{inventory,0,bytesReverified}' IS DISTINCT FROM 'false'
    OR result#>>'{inventory,0,editorialApproved}' IS DISTINCT FROM 'false'
    OR result#>>'{inventory,1,receiptPresent}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'readback inventory or conservative evidence mismatch';
  END IF;
  PERFORM set_config('becomuna.actor_person_id',foreign_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',foreign_org::text,true);
  BEGIN
    PERFORM becomuna_auth.read_curriculum_plan(
      foreign_sess,repeat('c',64),foreign_operation,import_id_new);
    RAISE EXCEPTION 'foreign curriculum readback accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_plan_imports(
      foreign_sess,repeat('c',64),foreign_operation)) THEN
    RAISE EXCEPTION 'foreign organization lists the import';
  END IF;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  IF result#>>'{publicationAuthorized}' IS DISTINCT FROM 'false'
    OR jsonb_array_length(result->'courses') IS DISTINCT FROM 2
    OR result#>>'{courses,0,courseVersionId}' IS DISTINCT FROM version_one::text
    OR result#>>'{courses,0,state}' IS DISTINCT FROM 'draft'
    OR result#>>'{courses,0,activityCount}' IS DISTINCT FROM '1'
    OR result#>>'{inventory,0,loadable}' IS DISTINCT FROM 'false'
    OR result#>>'{inventory,1,loadable}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'readback courses or loadable content mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_curriculum_plan_imports(
      sess,repeat('b',64),operation_id_new) l
      WHERE l.import_id=import_id_new AND l.package_key='synthetic' AND l.title='Synthetic plan'
        AND l.course_count=2 AND l.asset_count=2 AND l.loaded_count=1)<>1 THEN
    RAISE EXCEPTION 'import list mismatch';
  END IF;
  -- An operation-scoped workspace has no organization catalog authority.
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  PERFORM set_config('becomuna.workspace_operation_ids',operation_id_new::text,true);
  BEGIN
    PERFORM becomuna_auth.list_curriculum_plan_imports(sess,repeat('b',64),operation_id_new);
    RAISE EXCEPTION 'operation workspace listed organization imports';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM set_config('becomuna.workspace_operation_ids','',true);
  -- Original plan receipt is unchanged and still replayable.
  result:=becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,gen_random_uuid(),source_asset,source_digest,rights_grant,plan,compiled);
  IF result->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'original plan receipt changed'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM activity_assets WHERE asset_id=reading_asset)<>2
    OR (SELECT count(*) FROM curriculum_imports WHERE id=batch_import AND state='imported')<>1
    OR (SELECT count(*) FROM curriculum_external_refs WHERE import_id=import_id_new)<>6
    OR (SELECT count(*) FROM course_versions WHERE id IN(version_one,version_two) AND state='draft')<>2 THEN
    RAISE EXCEPTION 'incremental batch changed structure or duplicated links';
  END IF;
  -- Detect missing native placement rather than trusting an import receipt.
  DELETE FROM activity_assets WHERE asset_id=reading_asset AND activity_id=(
    SELECT activity_id FROM activity_assets WHERE asset_id=reading_asset ORDER BY activity_id LIMIT 1);
  SET LOCAL ROLE becomuna_app;
  result:=becomuna_auth.read_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new);
  IF result#>>'{inventory,0,linkedPlacements}' IS DISTINCT FROM '1'
    OR result#>>'{inventory,0,nativePlacementComplete}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'missing placement not reflected in readback';
  END IF;
  BEGIN
    PERFORM becomuna_auth.fulfill_curriculum_content(
      sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
    RAISE EXCEPTION 'stale receipt replay accepted after link loss';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  UPDATE asset_rights_grants SET revoked_at=now(),revoked_by=actor WHERE id=reading_grant;
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM becomuna_auth.fulfill_curriculum_content(
      sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
    RAISE EXCEPTION 'revoked content replay accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  result:=becomuna_auth.read_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new);
  IF result#>>'{inventory,0,rightsCurrent}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'revoked content remains current in readback';
  END IF;
  RESET ROLE;
  UPDATE asset_rights_grants SET revoked_at=now(),revoked_by=actor WHERE id=rights_grant;
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  BEGIN
    PERFORM becomuna_auth.scaffold_curriculum_plan(
      sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,compiled);
    RAISE EXCEPTION 'revoked source replay accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
END $scenario$;
ROLLBACK;
