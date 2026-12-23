-- 0182-curriculum-plan-release: readiness, review and publication of imported
-- courses, as the application role. Fixtures and mutations all roll back.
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
  video_batch jsonb;
  release record;
  review_one uuid:=gen_random_uuid();
  first_digest text;
  batch jsonb;
  plan jsonb;
  compiled jsonb;
  candidate jsonb;
  result jsonb;
  i integer;
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.curriculum_plan_placements(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.curriculum_plan_release_state(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.require_curriculum_plan_publisher(uuid,text,uuid,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.review_curriculum_plan_course(uuid,text,uuid,uuid,uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.read_curriculum_plan_release(uuid,text,uuid,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.read_curriculum_plan_file(uuid,text,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'internal curriculum release helper exposed';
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
  video_batch:=jsonb_build_object('schemaVersion','curriculum-content-batch/v1',
    'packageKey','synthetic','planRevision',1,'planDigest',repeat('d',64),'batchKey','video',
    'assets',jsonb_build_array(jsonb_build_object('assetKey','video','kind','video',
      'assetId',video_asset,'digest',repeat('9',64),'rightsGrantId',video_grant)));
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);
  PERFORM becomuna_auth.scaffold_curriculum_plan(
    sess,repeat('b',64),operation_id_new,import_id_new,source_asset,source_digest,rights_grant,plan,compiled);

  -- Missing required content blocks approval and publication, not rejection.
  SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
    sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_one;
  IF release.ready OR release.review_decision IS NOT NULL OR release.review_current
    OR release.blockers IS DISTINCT FROM '[{"assetKey":"reading","reason":"not_loaded"}]'::jsonb THEN
    RAISE EXCEPTION 'unloaded course release state mismatch: %',release;
  END IF;
  BEGIN
    PERFORM becomuna_auth.review_curriculum_plan_course(sess,repeat('b',64),operation_id_new,
      import_id_new,version_one,gen_random_uuid(),'approved',release.content_digest);
    RAISE EXCEPTION 'unready course approved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM becomuna_auth.review_curriculum_plan_course(sess,repeat('b',64),operation_id_new,
    import_id_new,version_one,gen_random_uuid(),'rejected',release.content_digest);
  IF EXISTS(SELECT 1 FROM becomuna_auth.read_curriculum_plan_file(
      sess,repeat('b',64),operation_id_new,import_id_new,'reading')) THEN
    RAISE EXCEPTION 'unloaded file is readable';
  END IF;

  first_digest:=release.content_digest;
  PERFORM becomuna_auth.fulfill_curriculum_content(
    sess,repeat('b',64),operation_id_new,import_id_new,batch_import,batch_asset,repeat('e',64),batch_grant,batch);
  SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
    sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_one;
  IF NOT release.ready OR release.blockers<>'[]'::jsonb OR release.content_digest=first_digest
    OR release.review_decision IS DISTINCT FROM 'rejected' OR release.review_current THEN
    RAISE EXCEPTION 'loaded course release state mismatch: %',release;
  END IF;
  BEGIN
    PERFORM becomuna_auth.review_curriculum_plan_course(sess,repeat('b',64),operation_id_new,
      import_id_new,version_one,gen_random_uuid(),'approved',first_digest);
    RAISE EXCEPTION 'review of earlier content accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  -- An ordinary review does not name the content, so it cannot release an import.
  BEGIN
    PERFORM becomuna_auth.review_curriculum(sess,repeat('b',64),operation_id_new,version_one,
      gen_random_uuid(),'approved','editorial_review');
    PERFORM becomuna_auth.publish_curriculum(sess,repeat('b',64),operation_id_new,version_one,gen_random_uuid());
    RAISE EXCEPTION 'ordinary review released an import';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    PERFORM becomuna_auth.review_curriculum(sess,repeat('b',64),operation_id_new,version_one,
      gen_random_uuid(),'approved','curriculum-plan-review/v1:'||release.content_digest);
    RAISE EXCEPTION 'ordinary review forged an import review';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- A second person opens the file and approves; repeating it is a replay.
  PERFORM set_config('becomuna.actor_person_id',reviewer::text,true);
  IF (SELECT count(*) FROM becomuna_auth.read_curriculum_plan_file(
      reviewer_sess,repeat('7',64),operation_id_new,import_id_new,'reading') f
      WHERE f.id=reading_asset)<>1 THEN
    RAISE EXCEPTION 'reviewer cannot open the loaded file';
  END IF;
  FOR i IN 1..2 LOOP
    PERFORM becomuna_auth.review_curriculum_plan_course(reviewer_sess,repeat('7',64),operation_id_new,
      import_id_new,version_one,review_one,'approved',release.content_digest);
  END LOOP;
  BEGIN
    PERFORM becomuna_auth.review_curriculum_plan_course(reviewer_sess,repeat('7',64),operation_id_new,
      import_id_new,version_one,review_one,'rejected',release.content_digest);
    RAISE EXCEPTION 'conflicting review replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- Another organization can neither read, review nor open anything.
  PERFORM set_config('becomuna.actor_person_id',foreign_actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',foreign_org::text,true);
  BEGIN
    PERFORM becomuna_auth.read_curriculum_plan_release(foreign_sess,repeat('c',64),foreign_operation,import_id_new);
    RAISE EXCEPTION 'foreign release read accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.review_curriculum_plan_course(foreign_sess,repeat('c',64),foreign_operation,
      import_id_new,version_one,gen_random_uuid(),'rejected',release.content_digest);
    RAISE EXCEPTION 'foreign review accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.read_curriculum_plan_file(foreign_sess,repeat('c',64),foreign_operation,import_id_new,'reading');
    RAISE EXCEPTION 'foreign file read accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',actor::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',publisher::text,true);

  -- Content loaded after approval needs a new review.
  BEGIN
    PERFORM becomuna_auth.fulfill_curriculum_content(sess,repeat('b',64),operation_id_new,import_id_new,
      gen_random_uuid(),video_batch_asset,repeat('8',64),video_batch_grant,video_batch);
    SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
      sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_one;
    IF NOT release.ready OR release.review_decision IS DISTINCT FROM 'approved' OR release.review_current THEN
      RAISE EXCEPTION 'approval outlived its content: %',release;
    END IF;
    BEGIN
      PERFORM becomuna_auth.publish_curriculum(sess,repeat('b',64),operation_id_new,version_one,gen_random_uuid());
      RAISE EXCEPTION 'changed content published on an earlier approval';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='undo later content';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
  -- Lapsed rights block an approved course.
  RESET ROLE;
  BEGIN
    UPDATE asset_rights_grants SET revoked_at=now(),revoked_by=actor WHERE id=reading_grant;
    SET LOCAL ROLE becomuna_app;
    SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
      sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_one;
    IF release.ready OR release.blockers IS DISTINCT FROM '[{"assetKey":"reading","reason":"rights_lapsed"}]'::jsonb THEN
      RAISE EXCEPTION 'lapsed rights not reported: %',release;
    END IF;
    BEGIN
      PERFORM becomuna_auth.publish_curriculum(sess,repeat('b',64),operation_id_new,version_one,gen_random_uuid());
      RAISE EXCEPTION 'content without rights published';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='restore rights';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
  SET LOCAL ROLE becomuna_app;

  -- Publish the approved course; its manifest lists the repeated file once.
  PERFORM becomuna_auth.publish_curriculum(sess,repeat('b',64),operation_id_new,version_one,gen_random_uuid());
  RESET ROLE;
  IF (SELECT state FROM course_versions WHERE id=version_one)<>'published'
    OR (SELECT state FROM course_versions WHERE id=version_two)<>'draft'
    OR (SELECT count(*) FROM content_manifest_items m JOIN content_manifests c ON c.id=m.manifest_id
      WHERE c.course_version_id=version_one AND m.asset_id=reading_asset)<>1
    OR (SELECT approved_by FROM content_manifests WHERE course_version_id=version_one)<>reviewer THEN
    RAISE EXCEPTION 'published course or manifest mismatch';
  END IF;
  SET LOCAL ROLE becomuna_app;
  result:=becomuna_auth.read_curriculum_plan(sess,repeat('b',64),operation_id_new,import_id_new);
  IF result#>>'{inventory,0,nativePlacementComplete}' IS DISTINCT FROM 'true'
    OR result#>>'{inventory,0,expectedPlacements}' IS DISTINCT FROM '4'
    OR result#>>'{inventory,1,expectedPlacements}' IS DISTINCT FROM '1'
    OR result#>>'{inventory,1,loadable}' IS DISTINCT FROM 'true'
    OR result#>>'{courses,0,state}' IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'import readback wrong after release: %',result->'inventory';
  END IF;
  BEGIN
    SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
      sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_one;
    PERFORM becomuna_auth.review_curriculum_plan_course(sess,repeat('b',64),operation_id_new,
      import_id_new,version_one,gen_random_uuid(),'rejected',release.content_digest);
    RAISE EXCEPTION 'published course reviewed again';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Later content reaches only the draft; the released course is unchanged.
  FOR i IN 1..2 LOOP
    result:=becomuna_auth.fulfill_curriculum_content(sess,repeat('b',64),operation_id_new,import_id_new,
      gen_random_uuid(),video_batch_asset,repeat('8',64),video_batch_grant,video_batch);
    IF result->>'replayed' IS DISTINCT FROM (i=2)::text
      OR (i=1 AND result->>'linkedCount' IS DISTINCT FROM '1') THEN
      RAISE EXCEPTION 'later content result mismatch: %',result;
    END IF;
  END LOOP;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM activity_assets aa JOIN activities a ON a.id=aa.activity_id
      JOIN lessons l ON l.id=a.lesson_id JOIN course_units u ON u.id=l.unit_id
      WHERE u.course_version_id=version_one AND aa.asset_id=video_asset) THEN
    RAISE EXCEPTION 'released course received later content';
  END IF;
  SET LOCAL ROLE becomuna_app;
  -- The importer may approve their own course (product owner, December 23).
  SELECT * INTO release FROM becomuna_auth.read_curriculum_plan_release(
    sess,repeat('b',64),operation_id_new,import_id_new) r WHERE r.course_version_id=version_two;
  IF NOT release.ready THEN RAISE EXCEPTION 'second course not ready: %',release; END IF;
  PERFORM becomuna_auth.review_curriculum_plan_course(sess,repeat('b',64),operation_id_new,
    import_id_new,version_two,gen_random_uuid(),'approved',release.content_digest);
  PERFORM becomuna_auth.publish_curriculum(sess,repeat('b',64),operation_id_new,version_two,gen_random_uuid());
  -- An operation-scoped workspace has no organization catalog authority.
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  PERFORM set_config('becomuna.workspace_operation_ids',operation_id_new::text,true);
  BEGIN
    PERFORM becomuna_auth.read_curriculum_plan_release(sess,repeat('b',64),operation_id_new,import_id_new);
    RAISE EXCEPTION 'operation workspace read an organization import';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  IF (SELECT count(*) FROM course_versions WHERE id IN(version_one,version_two) AND state='published')<>2
    OR (SELECT count(*) FROM domain_events WHERE event_kind='curriculum_plan.course_reviewed'
      AND aggregate_id IN(version_one,version_two))<>3 THEN
    RAISE EXCEPTION 'final release or review evidence mismatch';
  END IF;
END $scenario$;
ROLLBACK;
