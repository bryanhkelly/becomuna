-- 0275-curriculum-import-discard: discarding an unpublished import deletes its
-- drafts, keeps its record and frees its package key; a published course, a
-- draft used elsewhere and another organization are refused. As the
-- application role. Fixtures and mutations all roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $scenario$
DECLARE
  publisher uuid:=gen_random_uuid();
  foreign_org uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid();
  foreign_actor uuid:=gen_random_uuid();
  reviewer uuid:=gen_random_uuid();
  reviewer_sess uuid:=gen_random_uuid();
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
  video_batch_asset uuid:=gen_random_uuid();
  video_batch_grant uuid:=gen_random_uuid();
  video_asset uuid:=gen_random_uuid();
  video_grant uuid:=gen_random_uuid();
  release record;
  discarded record;
  second_import uuid:=gen_random_uuid();
  batch jsonb;
  plan jsonb;
  compiled jsonb;
  candidate jsonb;
  result jsonb;
  i integer;
BEGIN
  IF has_function_privilege('public','becomuna_auth.discard_curriculum_plan_import(uuid,text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'curriculum discard exposed';
  END IF;
  INSERT INTO organizations(id,name,status) VALUES
    (publisher,'Synthetic curriculum publisher','active'),
    (foreign_org,'Synthetic unrelated publisher','active');
  INSERT INTO persons(id,given_name,family_name,status) VALUES
    (actor,'Curriculum','Author','active'),(foreign_actor,'Other','Author','active'),
    (reviewer,'Second','Reviewer','active');
  INSERT INTO entity_refs(id,organization_id,kind) VALUES
    (scope_id_new,publisher,'organization'),(foreign_scope,foreign_org,'organization');
  INSERT INTO roles(id,code,name) VALUES(role_id_new,'scaffold_fixture_'||role_id_new::text,'Catalog fixture');
  INSERT INTO role_permissions(id,role_id,permission_id)
    SELECT gen_random_uuid(),role_id_new,id FROM permissions WHERE code='write_catalog';
  IF NOT FOUND THEN RAISE EXCEPTION 'missing native catalog permission'; END IF;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
    (gen_random_uuid(),actor,role_id_new,scope_id_new,now()-interval '1 hour'),
    (gen_random_uuid(),reviewer,role_id_new,scope_id_new,now()-interval '1 hour'),
    (gen_random_uuid(),foreign_actor,role_id_new,foreign_scope,now()-interval '1 hour');
  INSERT INTO operations(id,operator_id,name,kind,status) VALUES
    (operation_id_new,publisher,'Curriculum fixture','adult_learning','active'),
    (foreign_operation,foreign_org,'Foreign fixture','adult_learning','active');
  INSERT INTO entity_refs(id,operation_id,kind) VALUES
    (gen_random_uuid(),operation_id_new,'operation'),
    (gen_random_uuid(),foreign_operation,'operation');
  FOR principal IN SELECT * FROM (VALUES
    (actor,sess,repeat('b',64)),(foreign_actor,foreign_sess,repeat('c',64)),
    (reviewer,reviewer_sess,repeat('7',64))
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
    (reading_asset,publisher,'synthetic/reading/'||reading_asset::text,'application/pdf',repeat('f',64),'restricted'),
    (video_batch_asset,publisher,'synthetic/batch/'||video_batch_asset::text,'application/json',repeat('8',64),'restricted'),
    (video_asset,publisher,'synthetic/video/'||video_asset::text,'video/mp4',repeat('9',64),'restricted');
  INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES
    (batch_grant,batch_asset,publisher,'instruction',now()-interval '1 minute'),
    (reading_grant,reading_asset,publisher,'instruction',now()-interval '1 minute'),
    (video_batch_grant,video_batch_asset,publisher,'instruction',now()-interval '1 minute'),
    (video_grant,video_asset,publisher,'instruction',now()-interval '1 minute');
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,
    content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,
    scan_provider,scan_reference,activated_at)
  VALUES
    (source_asset,publisher,operation_id_new,actor,'application/json',100,source_digest,
      'verified',now()+interval '1 hour',now(),source_asset,'synthetic','fixture-'||source_asset::text,now()),
    (batch_asset,publisher,operation_id_new,actor,'application/json',100,repeat('e',64),
      'verified',now()+interval '1 hour',now(),batch_asset,'synthetic','fixture-'||batch_asset::text,now()),
    (reading_asset,publisher,operation_id_new,actor,'application/pdf',100,repeat('f',64),
      'verified',now()+interval '1 hour',now(),reading_asset,'synthetic','fixture-'||reading_asset::text,now()),
    (video_batch_asset,publisher,operation_id_new,actor,'application/json',100,repeat('8',64),
      'verified',now()+interval '1 hour',now(),video_batch_asset,'synthetic','fixture-'||video_batch_asset::text,now()),
    (video_asset,publisher,operation_id_new,actor,'video/mp4',100,repeat('9',64),
      'verified',now()+interval '1 hour',now(),video_asset,'synthetic','fixture-'||video_asset::text,now());
  -- The first course needs the reading, which it uses twice, and may go
  -- without the video; the second needs the video.
  plan:=jsonb_build_object('schemaVersion','curriculum-plan/v1','packageKey','synthetic',
    'revision',1,'title','Synthetic plan','assets',jsonb_build_array(
      jsonb_build_object('key','reading','title','Reading','kind','reading'),
      jsonb_build_object('key','video','title','Video','kind','video')),
    'courses',jsonb_build_array(
      jsonb_build_object('key','one','title','First','deliveryPlans',jsonb_build_array(
        jsonb_build_object('key','self','mode','self_paced','sessions','[]'::jsonb,
          'requiredAssetKeys',jsonb_build_array('reading'),'optionalAssetKeys',jsonb_build_array('video')))),
      jsonb_build_object('key','two','title','Second','deliveryPlans',jsonb_build_array(
        jsonb_build_object('key','self','mode','self_paced','sessions','[]'::jsonb,
          'requiredAssetKeys',jsonb_build_array('video'),'optionalAssetKeys',jsonb_build_array('reading'))))));
  compiled:=jsonb_build_object('packageKey','synthetic','revision',1,
    'planDigest',repeat('d',64),'structurallyComplete',true,'persisted',false,
    'publicationAuthorized',false,'candidates','[]'::jsonb);
  FOR i IN 1..2 LOOP
    candidate:=jsonb_build_object(
      'externalKey',CASE WHEN i=1 THEN 'one' ELSE 'two' END,
      'courseId',CASE WHEN i=1 THEN course_one ELSE course_two END,
      'courseVersionId',CASE WHEN i=1 THEN version_one ELSE version_two END,
      'title',CASE WHEN i=1 THEN 'First' ELSE 'Second' END,
      'code','RELEASE-'||(CASE WHEN i=1 THEN course_one ELSE course_two END)::text,
      'revision',1,'units',jsonb_build_array(jsonb_build_object(
        'externalKey','module','id',gen_random_uuid(),'title','Module',
        'lessons',jsonb_build_array(jsonb_build_object(
          'externalKey','lesson','id',gen_random_uuid(),'title','Lesson',
          'activities',jsonb_build_array(
            jsonb_build_object('externalKey','read','id',gen_random_uuid(),'title','Read','kind','reading',
              'assetId',NULL::uuid,'linkId',NULL::uuid,'plannedAssetKeys',jsonb_build_array('reading')),
            jsonb_build_object('externalKey','again','id',gen_random_uuid(),'title','Read again','kind','reading',
              'assetId',NULL::uuid,'linkId',NULL::uuid,'plannedAssetKeys',jsonb_build_array('reading')),
            jsonb_build_object('externalKey','watch','id',gen_random_uuid(),'title','Watch','kind','video',
              'assetId',NULL::uuid,'linkId',NULL::uuid,'plannedAssetKeys',jsonb_build_array('video'))))))));
    compiled:=jsonb_set(compiled,'{candidates}',(compiled->'candidates')||jsonb_build_array(candidate));
  END LOOP;
  batch:=jsonb_build_object('schemaVersion','curriculum-content-batch/v1',
    'packageKey','synthetic','planRevision',1,'planDigest',repeat('d',64),'batchKey','reading',
    'assets',jsonb_build_array(jsonb_build_object('assetKey','reading','kind','reading',
      'assetId',reading_asset,'digest',repeat('f',64),'rightsGrantId',reading_grant)));
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,compiled);

  PERFORM becomuna_auth.fulfill_curriculum_content(
    sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
  SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
    sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_one;
  PERFORM becomuna_auth.review_curriculum_plan_course(sess,repeat('b',64),operation_id_new,
    import_id_new,version_one,gen_random_uuid(),'approved',release.content_digest);

  -- Another organization, and a workspace for one operation, are refused.
  PERFORM set_config('becomuna.actor_person_id',foreign_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',foreign_org::text,true);
  BEGIN
    PERFORM becomuna_auth.discard_curriculum_plan_import(foreign_sess,repeat('c',64),foreign_operation,import_id_new);
    RAISE EXCEPTION 'foreign discard accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  BEGIN
    PERFORM set_config('becomuna.workspace_organization_wide','false',true);
    PERFORM set_config('becomuna.workspace_operation_ids',operation_id_new::text,true);
    PERFORM becomuna_auth.discard_curriculum_plan_import(sess,repeat('b',64),operation_id_new,import_id_new);
    RAISE EXCEPTION 'operation workspace discarded an organization import';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- A draft something else refers to keeps the whole import.
  RESET ROLE;
  BEGIN
    INSERT INTO curriculum_supplements(id,operation_id,course_version_id,author_id,title)
      VALUES(gen_random_uuid(),operation_id_new,version_two,actor,'Local addition');
    SET LOCAL ROLE becomuna_app;
    BEGIN
      PERFORM becomuna_auth.discard_curriculum_plan_import(sess,repeat('b',64),operation_id_new,import_id_new);
      RAISE EXCEPTION 'a draft in use was discarded';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RESET ROLE;
    IF (SELECT count(*) FROM course_versions WHERE id IN(version_one,version_two))<>2
      OR (SELECT state FROM curriculum_imports WHERE id=import_id_new)<>'imported' THEN
      RAISE EXCEPTION 'a refused discard changed the import';
    END IF;
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='undo supplement';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;

  -- One published course keeps the whole import.
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM becomuna_auth.publish_curriculum(sess,repeat('b',64),operation_id_new,version_one,gen_random_uuid());
    BEGIN
      PERFORM becomuna_auth.discard_curriculum_plan_import(sess,repeat('b',64),operation_id_new,import_id_new);
      RAISE EXCEPTION 'a published import was discarded';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='undo publication';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;

  -- The discard itself, and its repetition.
  FOR i IN 1..2 LOOP
    SELECT * INTO discarded FROM becomuna_auth.discard_curriculum_plan_import(
      sess,repeat('b',64),operation_id_new,import_id_new);
    IF discarded.import_id<>import_id_new OR discarded.replayed IS DISTINCT FROM (i=2) THEN
      RAISE EXCEPTION 'discard result mismatch: %',discarded;
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_curriculum_plan_imports(sess,repeat('b',64),operation_id_new)) THEN
    RAISE EXCEPTION 'a discarded import is still listed';
  END IF;
  BEGIN
    PERFORM becomuna_auth.read_curriculum_plan(sess,repeat('b',64),operation_id_new,import_id_new);
    RAISE EXCEPTION 'a discarded import is still readable';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM courses WHERE id IN(course_one,course_two))
    OR EXISTS(SELECT 1 FROM curriculum_external_refs WHERE import_id=import_id_new)
    OR EXISTS(SELECT 1 FROM activity_assets WHERE asset_id=reading_asset)
    OR (SELECT count(*) FROM curriculum_imports WHERE id IN(import_id_new,batch_import) AND state='rejected')<>2
    OR (SELECT report->'plan' FROM curriculum_imports WHERE id=import_id_new) IS DISTINCT FROM plan
    OR NOT EXISTS(SELECT 1 FROM assets WHERE id=reading_asset)
    OR (SELECT count(*) FROM domain_events WHERE event_kind='curriculum_plan.discarded'
      AND aggregate_id=import_id_new)<>1
    OR NOT EXISTS(SELECT 1 FROM domain_events WHERE event_kind='curriculum_plan.course_reviewed'
      AND aggregate_id=version_one) THEN
    RAISE EXCEPTION 'discard left drafts or lost its record';
  END IF;

  -- The package key is free, and the same files load into the new import.
  SET LOCAL ROLE becomuna_app;
  plan:=jsonb_set(plan,'{title}','"Corrected plan"');
  result:=becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,second_import,source_asset,source_digest,rights_grant,plan,compiled);
  IF result->>'replayed' IS DISTINCT FROM 'false' OR result->>'importId' IS DISTINCT FROM second_import::text THEN
    RAISE EXCEPTION 'corrected import mismatch: %',result;
  END IF;
  result:=becomuna_auth.fulfill_curriculum_content(
    sess,repeat('b',64),operation_id_new,second_import,gen_random_uuid(),batch_asset,repeat('e',64),batch_grant,batch);
  IF result->>'linkedCount' IS DISTINCT FROM '4' THEN
    RAISE EXCEPTION 'corrected import did not load: %',result;
  END IF;
  RESET ROLE;
END $scenario$;
ROLLBACK;
