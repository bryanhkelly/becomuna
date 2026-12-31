-- 0284-curriculum-plan-revisions: change a published imported course by
-- importing the next revision of its plan.
-- 1. A plan with a known package key and the next revision becomes a new draft
--    version of the same courses, once a course of the revision before it is
--    published. Until then the earlier import is discarded instead.
-- 2. Files the new revision still plans are carried over with their rights.
-- 3. A published version never changes, and a class keeps the version it uses.
--    A class may move to a newer version of its course only while nothing is
--    recorded against the lessons it has.
-- Existing tables. Replaces five functions with the same signatures and adds
-- one.

-- ---------------------------------------------------------------------------
-- 1. A further version of a course that exists. Otherwise unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.author_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course uuid, p_course_version uuid,
  p_title text, p_code text, p_revision integer, p_structure jsonb
) RETURNS TABLE (course_version_id uuid, state text, unit_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  existing course_versions%ROWTYPE;
  unit jsonb;
  lesson jsonb;
  activity jsonb;
  unit_count integer := 0;
  lesson_count integer := 0;
  activity_count integer := 0;
  asset_id uuid;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR btrim(p_title) = '' OR btrim(p_code) = '' OR p_revision < 1
     OR jsonb_typeof(p_structure) IS DISTINCT FROM 'array' OR jsonb_array_length(p_structure) < 1 THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM course_versions WHERE id = p_course_version;
  IF FOUND THEN
    IF existing.course_id <> p_course OR existing.title <> p_title OR existing.revision <> p_revision THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    IF (SELECT count(*) FROM course_units WHERE course_version_id = existing.id) <> jsonb_array_length(p_structure) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.state, jsonb_array_length(p_structure);
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM courses c WHERE c.id = p_course) THEN
    -- A further version of the same course, after all it has.
    IF NOT EXISTS (SELECT 1 FROM courses c WHERE c.id = p_course AND c.publisher_id = operator AND c.code = p_code)
       OR EXISTS (SELECT 1 FROM course_versions v WHERE v.course_id = p_course AND v.revision >= p_revision) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO courses (id, publisher_id, title, code) VALUES (p_course, operator, p_title, p_code);
  END IF;
  INSERT INTO course_versions (id, course_id, revision, title, state)
  VALUES (p_course_version, p_course, p_revision, p_title, 'draft');
  FOR unit IN SELECT value FROM jsonb_array_elements(p_structure) LOOP
    unit_count := unit_count + 1;
    IF btrim(unit->>'title') = '' OR unit->>'id' IS NULL THEN
      RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO course_units (id, course_version_id, title, position)
    VALUES ((unit->>'id')::uuid, p_course_version, unit->>'title', unit_count);
    lesson_count := 0;
    IF jsonb_typeof(unit->'lessons') IS DISTINCT FROM 'array' OR jsonb_array_length(unit->'lessons') < 1 THEN
      RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
    END IF;
    FOR lesson IN SELECT value FROM jsonb_array_elements(unit->'lessons') LOOP
      lesson_count := lesson_count + 1;
      IF btrim(lesson->>'title') = '' OR lesson->>'id' IS NULL THEN
        RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
      END IF;
      INSERT INTO lessons (id, unit_id, title, position)
      VALUES ((lesson->>'id')::uuid, (unit->>'id')::uuid, lesson->>'title', lesson_count);
      activity_count := 0;
      IF jsonb_typeof(lesson->'activities') IS DISTINCT FROM 'array' OR jsonb_array_length(lesson->'activities') < 1 THEN
        RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
      END IF;
      FOR activity IN SELECT value FROM jsonb_array_elements(lesson->'activities') LOOP
        activity_count := activity_count + 1;
        IF btrim(activity->>'title') = '' OR activity->>'id' IS NULL
           OR activity->>'kind' NOT IN ('reading', 'video', 'exercise', 'discussion', 'project', 'practice', 'other') THEN
          RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO activities (id, lesson_id, title, kind, position, configuration)
        VALUES ((activity->>'id')::uuid, (lesson->>'id')::uuid, activity->>'title', activity->>'kind', activity_count, '{}'::jsonb);
        IF NULLIF(activity->>'assetId', '') IS NOT NULL THEN
          asset_id := (activity->>'assetId')::uuid;
          IF NOT EXISTS (SELECT 1 FROM assets WHERE id = asset_id AND owner_id = operator) THEN
            RAISE EXCEPTION 'content asset is invalid' USING ERRCODE = 'check_violation';
          END IF;
          INSERT INTO activity_assets (id, activity_id, asset_id, position)
          VALUES ((activity->>'linkId')::uuid, (activity->>'id')::uuid, asset_id, 1);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN QUERY SELECT p_course_version, 'draft'::text, unit_count;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Import the first revision of a package, or the one after its newest.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.scaffold_curriculum_plan(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid,
  p_source_asset uuid,p_source_digest text,p_rights_grant uuid,
  p_plan jsonb,p_compiled jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid;
  publisher uuid;
  package_key text;
  source_system_key text;
  plan_revision integer;
  prior curriculum_imports%ROWTYPE;
  latest curriculum_imports%ROWTYPE;
  receipt jsonb;
  course jsonb;
  unit jsonb;
  lesson jsonb;
  activity jsonb;
  course_key text;
  lesson_key text;
  course_id uuid;
  version_id uuid;
  authored record;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  -- Scope cannot be supplied by the caller's plan; require organization authority.
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog')
    OR NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,p_source_asset,p_source_digest,p_rights_grant)
    OR NOT EXISTS(SELECT 1 FROM assets a WHERE a.id=p_source_asset
      AND a.mime_type='application/json') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  PERFORM becomuna_auth.require_curriculum_managed_assets(publisher,
    jsonb_build_array(jsonb_build_object('assetId',p_source_asset,'digest',p_source_digest,
      'rightsGrantId',p_rights_grant,'operationId',p_operation)));
  IF p_import IS NULL OR p_source_digest IS NULL
    OR p_source_digest !~ '^[a-f0-9]{64}$'
    OR p_plan IS NULL OR p_compiled IS NULL
    OR octet_length(p_plan::text)>8000000 OR octet_length(p_compiled::text)>16000000
    OR p_plan->>'schemaVersion' IS DISTINCT FROM 'curriculum-plan/v1'
    OR COALESCE(p_plan->>'revision','') !~ '^[1-9][0-9]{0,8}$'
    OR p_compiled->>'revision' IS DISTINCT FROM p_plan->>'revision'
    OR p_compiled->>'structurallyComplete' IS DISTINCT FROM 'true'
    OR p_compiled->>'persisted' IS DISTINCT FROM 'false'
    OR p_compiled->>'publicationAuthorized' IS DISTINCT FROM 'false'
    OR COALESCE(p_compiled->>'planDigest','') !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_compiled->'candidates') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_plan->'courses') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid curriculum scaffold' USING ERRCODE='check_violation';
  END IF;
  IF jsonb_array_length(p_compiled->'candidates') NOT BETWEEN 1 AND 200
    OR jsonb_array_length(p_compiled->'candidates')<>jsonb_array_length(p_plan->'courses') THEN
    RAISE EXCEPTION 'invalid course inventory' USING ERRCODE='check_violation';
  END IF;
  package_key:=p_plan->>'packageKey';
  plan_revision:=(p_plan->>'revision')::integer;
  IF COALESCE(package_key,'') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
    OR p_compiled->>'packageKey' IS DISTINCT FROM package_key THEN
    RAISE EXCEPTION 'invalid package identity' USING ERRCODE='check_violation';
  END IF;
  source_system_key:='curriculum-plan/v1/'||package_key;
  -- Same publisher/package is serialized even when conflicting digests differ.
  PERFORM pg_advisory_xact_lock(hashtextextended(publisher::text||'/'||source_system_key,0));
  receipt:=jsonb_build_object(
    'packageKey',package_key,'revision',plan_revision,'planDigest',p_compiled->>'planDigest',
    'plan',p_plan,'compiled',p_compiled,'sourceRightsGrantId',p_rights_grant,
    'releaseBlocked',true);
  SELECT * INTO prior FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key AND i.digest=p_source_digest;
  IF FOUND THEN
    IF prior.format='curriculum-plan/v1' AND prior.state='imported'
      AND prior.source_asset_id=p_source_asset AND prior.report=receipt THEN
      RETURN jsonb_build_object('importId',prior.id,'state','imported',
        'releaseBlocked',true,'replayed',true);
    END IF;
    RAISE EXCEPTION 'curriculum package revision conflict' USING ERRCODE='unique_violation';
  END IF;
  -- A revision follows the one before it, once that one has reached classes.
  -- Until then the earlier import is discarded and corrected instead.
  SELECT * INTO latest FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key
    ORDER BY (i.report->>'revision')::integer DESC LIMIT 1;
  IF latest.id IS NULL AND plan_revision<>1 THEN
    RAISE EXCEPTION 'the first import of a package is revision 1' USING ERRCODE='check_violation';
  END IF;
  IF latest.id IS NOT NULL THEN
    IF plan_revision<>(latest.report->>'revision')::integer+1 THEN
      RAISE EXCEPTION 'curriculum package revision conflict' USING ERRCODE='unique_violation';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM curriculum_external_refs r
      JOIN course_versions v ON v.id=r.course_version_id
      WHERE r.import_id=latest.id AND v.state<>'draft') THEN
      RAISE EXCEPTION 'the revision before is still a draft' USING ERRCODE='check_violation';
    END IF;
  END IF;
  INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
    VALUES(p_import,publisher,p_source_asset,'curriculum-plan/v1',source_system_key,
      p_source_digest,'validated',receipt);
  FOR course IN SELECT value FROM jsonb_array_elements(p_compiled->'candidates') LOOP
    IF COALESCE(course->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
      OR course->>'revision' IS DISTINCT FROM plan_revision::text
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_plan->'courses') item
        WHERE item->>'key'=course->>'externalKey' AND item->>'title'=course->>'title') THEN
      RAISE EXCEPTION 'invalid compiled course' USING ERRCODE='check_violation';
    END IF;
    course_id:=(course->>'courseId')::uuid;
    version_id:=(course->>'courseVersionId')::uuid;
    -- Never adopt an arbitrary pre-existing native record or the old partial replay path.
    -- A course that is already here must come from this package.
    IF EXISTS(SELECT 1 FROM course_versions v WHERE v.id=version_id)
      OR (EXISTS(SELECT 1 FROM courses c WHERE c.id=course_id)
        AND NOT EXISTS(SELECT 1 FROM course_versions v
          JOIN curriculum_external_refs r ON r.course_version_id=v.id
          JOIN curriculum_imports i ON i.id=r.import_id
          WHERE v.course_id=(course->>'courseId')::uuid AND i.owner_id=publisher
            AND i.source_system=source_system_key AND i.state='imported')) THEN
      RAISE EXCEPTION 'native curriculum identity conflict' USING ERRCODE='unique_violation';
    END IF;
    IF jsonb_typeof(course->'units') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'invalid compiled units' USING ERRCODE='check_violation';
    END IF;
    FOR unit IN SELECT value FROM jsonb_array_elements(course->'units') LOOP
      IF COALESCE(unit->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
        OR jsonb_typeof(unit->'lessons') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'invalid compiled unit' USING ERRCODE='check_violation';
      END IF;
      FOR lesson IN SELECT value FROM jsonb_array_elements(unit->'lessons') LOOP
        IF COALESCE(lesson->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
          OR jsonb_typeof(lesson->'activities') IS DISTINCT FROM 'array' THEN
          RAISE EXCEPTION 'invalid compiled lesson' USING ERRCODE='check_violation';
        END IF;
        FOR activity IN SELECT value FROM jsonb_array_elements(lesson->'activities') LOOP
          IF COALESCE(activity->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
            OR activity->>'assetId' IS NOT NULL OR activity->>'linkId' IS NOT NULL THEN
            RAISE EXCEPTION 'scaffold cannot attach content' USING ERRCODE='check_violation';
          END IF;
        END LOOP;
      END LOOP;
    END LOOP;
    SELECT * INTO STRICT authored FROM becomuna_auth.author_curriculum(
      p_session,p_digest,p_operation,course_id,version_id,
      course->>'title',course->>'code',plan_revision,course->'units');
    IF authored.course_version_id<>version_id OR authored.state<>'draft' THEN
      RAISE EXCEPTION 'native curriculum scaffold mismatch' USING ERRCODE='check_violation';
    END IF;
    course_key:='course/'||(course->>'externalKey');
    INSERT INTO curriculum_external_refs(id,import_id,external_key,course_version_id)
      VALUES(gen_random_uuid(),p_import,course_key,version_id);
    FOR unit IN SELECT value FROM jsonb_array_elements(course->'units') LOOP
      FOR lesson IN SELECT value FROM jsonb_array_elements(unit->'lessons') LOOP
        lesson_key:=course_key||'/module/'||(unit->>'externalKey')||'/lesson/'||(lesson->>'externalKey');
        INSERT INTO curriculum_external_refs(id,import_id,external_key,lesson_id)
          VALUES(gen_random_uuid(),p_import,lesson_key,(lesson->>'id')::uuid);
        FOR activity IN SELECT value FROM jsonb_array_elements(lesson->'activities') LOOP
          INSERT INTO curriculum_external_refs(id,import_id,external_key,activity_id)
            VALUES(gen_random_uuid(),p_import,lesson_key||'/activity/'||(activity->>'externalKey'),
              (activity->>'id')::uuid);
        END LOOP;
      END LOOP;
    END LOOP;
  END LOOP;
  UPDATE curriculum_imports SET state='imported' WHERE id=p_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.scaffolded','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'publisherId',publisher,'packageKey',package_key,
        'revision',plan_revision));
  RETURN jsonb_build_object('importId',p_import,'state','imported',
    'releaseBlocked',true,'replayed',false);
END $fn$;

-- ---------------------------------------------------------------------------
-- 3. Carry the files of the revision before into a new one.
-- ---------------------------------------------------------------------------
-- Each content list is copied for the new import with the files it still
-- plans, except those the caller is about to load again.
CREATE FUNCTION becomuna_auth.carry_curriculum_plan_content(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid,p_replaced text[]
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid;
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  previous uuid;
  targets jsonb;
  batch_row curriculum_imports%ROWTYPE;
  kept jsonb;
  item jsonb;
  target uuid;
  carried integer:=0;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  publisher:=becomuna_auth.require_curriculum_plan_publisher(
    p_session,p_digest,p_operation,p_import);
  SELECT * INTO plan_row FROM curriculum_imports i WHERE i.id=p_import FOR UPDATE;
  IF EXISTS(SELECT 1 FROM curriculum_imports b
    WHERE b.owner_id=publisher AND b.format='curriculum-content-batch/v1'
      AND b.state='imported' AND b.report->>'planImportId'=p_import::text) THEN
    RAISE EXCEPTION 'content batch conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT i.id INTO previous FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=plan_row.source_system AND i.state='imported'
      AND (i.report->>'revision')::integer=(plan_row.report->>'revision')::integer-1;
  IF previous IS NULL THEN RETURN 0; END IF;
  -- Where the new revision places each file it can hold, resolved once.
  SELECT COALESCE(jsonb_object_agg(p.asset_key,p.activities),'{}'::jsonb) INTO targets FROM (
    SELECT e.asset_key,jsonb_agg(DISTINCT e.activity_id) AS activities
      FROM becomuna_auth.curriculum_plan_placements(p_import,publisher) e
      JOIN jsonb_array_elements(plan_row.report->'plan'->'assets') a ON a.value->>'key'=e.asset_key
     GROUP BY e.asset_key
    HAVING bool_and(e.placement_valid AND becomuna_auth.curriculum_plan_placement_accepts(
      e.activity_kind,a.value->>'kind'))) p;
  FOR batch_row IN SELECT * FROM curriculum_imports b
    WHERE b.owner_id=publisher AND b.format='curriculum-content-batch/v1'
      AND b.state='imported' AND b.report->>'planImportId'=previous::text
    ORDER BY b.created_at,b.id
  LOOP
    IF becomuna_auth.knowledge_source_rights_valid(publisher,batch_row.source_asset_id,
      batch_row.digest,(batch_row.report->>'sourceRightsGrantId')::uuid) IS NOT TRUE THEN
      CONTINUE;
    END IF;
    -- A file whose rights lapsed is left out, and shows as not loaded.
    SELECT jsonb_agg(x.value ORDER BY x.ordinality) INTO kept
      FROM jsonb_array_elements(batch_row.report->'batch'->'assets') WITH ORDINALITY x
     WHERE targets ? (x.value->>'assetKey')
       AND (x.value->>'assetKey')<>ALL(COALESCE(p_replaced,'{}'::text[]))
       AND EXISTS(SELECT 1 FROM jsonb_array_elements(plan_row.report->'plan'->'assets') a
         WHERE a.value->>'key'=x.value->>'assetKey' AND a.value->>'kind'=x.value->>'kind')
       AND becomuna_auth.knowledge_source_rights_valid(publisher,(x.value->>'assetId')::uuid,
         x.value->>'digest',(x.value->>'rightsGrantId')::uuid);
    CONTINUE WHEN kept IS NULL;
    INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
      VALUES(gen_random_uuid(),publisher,batch_row.source_asset_id,'curriculum-content-batch/v1',
        'curriculum-content-batch/v1/'||p_import::text||'/'||(batch_row.report->'batch'->>'batchKey'),
        batch_row.digest,'imported',
        batch_row.report||jsonb_build_object('planImportId',p_import,'carriedFrom',batch_row.id,
          'batch',(batch_row.report->'batch')||jsonb_build_object(
            'planRevision',plan_row.report->'revision','planDigest',plan_row.report->>'planDigest',
            'assets',kept)));
    FOR item IN SELECT value FROM jsonb_array_elements(kept) LOOP
      FOR target IN SELECT value::uuid FROM jsonb_array_elements_text(targets->(item->>'assetKey')) LOOP
        INSERT INTO activity_assets(id,activity_id,asset_id,position)
          SELECT gen_random_uuid(),target,(item->>'assetId')::uuid,COALESCE(max(aa.position),0)+1
            FROM activity_assets aa WHERE aa.activity_id=target;
      END LOOP;
      carried:=carried+1;
    END LOOP;
  END LOOP;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.content_carried','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'previousImportId',previous,'carriedCount',carried));
  RETURN carried;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.carry_curriculum_plan_content(uuid,text,uuid,uuid,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.carry_curriculum_plan_content(uuid,text,uuid,uuid,text[]) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. Discard a revision, keeping the versions published before it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.discard_curriculum_plan_import(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS TABLE(import_id uuid,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  publisher uuid;
  package_key text;
  plan_row curriculum_imports%ROWTYPE;
  versions uuid[];
  course_ids uuid[];
  lesson_ids uuid[];
  activity_ids uuid[];
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  SELECT i.report->>'packageKey' INTO package_key FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=publisher AND i.format='curriculum-plan/v1';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  -- The lock an import of this package takes, then the order publication and
  -- review use: the course versions, then their import.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    publisher::text||'/curriculum-plan/v1/'||package_key,0));
  PERFORM 1 FROM course_versions v WHERE v.id IN (
      SELECT r.course_version_id FROM curriculum_external_refs r WHERE r.import_id=p_import)
    ORDER BY v.id FOR UPDATE;
  SELECT i.* INTO plan_row FROM curriculum_imports i WHERE i.id=p_import FOR UPDATE;
  IF plan_row.state='rejected' THEN
    RETURN QUERY SELECT p_import,true;
    RETURN;
  END IF;
  IF plan_row.state<>'imported' THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT array_agg(v.id),array_agg(v.course_id) INTO versions,course_ids
    FROM course_versions v WHERE v.id IN (
      SELECT r.course_version_id FROM curriculum_external_refs r WHERE r.import_id=p_import);
  IF EXISTS(SELECT 1 FROM course_versions v WHERE v.id=ANY(versions) AND v.state<>'draft') THEN
    RAISE EXCEPTION 'a course of this import was published' USING ERRCODE='check_violation';
  END IF;
  SELECT array_agg(l.id) INTO lesson_ids FROM lessons l
    JOIN course_units u ON u.id=l.unit_id WHERE u.course_version_id=ANY(versions);
  SELECT array_agg(a.id) INTO activity_ids FROM activities a WHERE a.lesson_id=ANY(lesson_ids);
  BEGIN
    DELETE FROM curriculum_external_refs r WHERE r.import_id=p_import;
    DELETE FROM activity_assets x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activity_competencies x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activities a WHERE a.id=ANY(activity_ids);
    DELETE FROM lesson_teacher_guides g WHERE g.lesson_id=ANY(lesson_ids);
    DELETE FROM lessons l WHERE l.id=ANY(lesson_ids);
    DELETE FROM course_units u WHERE u.course_version_id=ANY(versions);
    DELETE FROM publication_review_decisions d WHERE d.course_version_id=ANY(versions);
    DELETE FROM course_versions v WHERE v.id=ANY(versions);
    -- Versions an earlier revision published keep their course.
    DELETE FROM courses c WHERE c.id=ANY(course_ids)
      AND NOT EXISTS(SELECT 1 FROM course_versions v WHERE v.course_id=c.id);
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'a draft of this import is used elsewhere' USING ERRCODE='check_violation';
  END;
  UPDATE curriculum_imports i SET state='rejected'
    WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
      AND i.state='imported' AND i.report->>'planImportId'=p_import::text;
  -- No package key contains '#', so the kept record cannot block a later import.
  UPDATE curriculum_imports i
    SET state='rejected',source_system=i.source_system||'#discarded/'||i.id::text
    WHERE i.id=p_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.discarded','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'publisherId',publisher,'packageKey',package_key,
        'courseVersionIds',to_jsonb(versions)));
  RETURN QUERY SELECT p_import,false;
END $fn$;

-- ---------------------------------------------------------------------------
-- 5. Publish only the newest revision of a course.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.guard_curriculum_plan_scaffold_release()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  plan_row curriculum_imports%ROWTYPE;
  release record;
  review publication_review_decisions%ROWTYPE;
BEGIN
  IF NEW.state<>'published' OR OLD.state IS NOT DISTINCT FROM NEW.state THEN
    RETURN NEW;
  END IF;
  -- Content loading holds this row for update, so nothing loads in between.
  SELECT i.* INTO plan_row FROM curriculum_imports i
    WHERE i.format='curriculum-plan/v1' AND i.id IN (
      SELECT r.import_id FROM curriculum_external_refs r WHERE r.course_version_id=NEW.id)
    FOR SHARE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM course_versions v
    WHERE v.course_id=NEW.course_id AND v.revision>NEW.revision) THEN
    RAISE EXCEPTION 'a later revision of this course is imported' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO release FROM becomuna_auth.curriculum_plan_release_state(
    plan_row.id,plan_row.owner_id,NEW.id);
  IF release.ready IS NOT TRUE THEN
    RAISE EXCEPTION 'imported curriculum is not ready for release'
      USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO review FROM publication_review_decisions d
    WHERE d.course_version_id=NEW.id ORDER BY d.decided_at DESC,d.id DESC LIMIT 1;
  IF review.decision IS DISTINCT FROM 'approved'
    OR review.claim_key IS DISTINCT FROM
      'curriculum-plan-review/v1:'||release.content_digest THEN
    RAISE EXCEPTION 'imported curriculum needs a review of its current content'
      USING ERRCODE='check_violation';
  END IF;
  -- The course goes by the title of its newest published version.
  UPDATE courses c SET title=NEW.title WHERE c.id=NEW.course_id AND c.title<>NEW.title;
  RETURN NEW;
END $fn$;

-- ---------------------------------------------------------------------------
-- 6. Move a class that has not started to a newer version of its course.
-- ---------------------------------------------------------------------------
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
    IF NOT EXISTS (SELECT 1 FROM course_versions earlier WHERE earlier.id = current_version
         AND earlier.course_id = version_row.course_id AND earlier.revision < version_row.revision) THEN
      RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
    END IF;
    -- A newer version has its own lessons and activities, so a class may move
    -- to it only while nothing is recorded against the ones it has.
    IF EXISTS (SELECT 1 FROM course_attempts x WHERE x.class_id = cls.id)
       OR EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.class_id = cls.id AND (
            EXISTS (SELECT 1 FROM learner_activity_events x WHERE x.class_enrollment_id = ce.id)
         OR EXISTS (SELECT 1 FROM activity_completions x WHERE x.class_enrollment_id = ce.id)
         OR EXISTS (SELECT 1 FROM learner_lesson_notes x WHERE x.class_enrollment_id = ce.id)))
       OR EXISTS (SELECT 1 FROM gradebook_items x WHERE x.class_id = cls.id AND x.activity_id IS NOT NULL)
       OR EXISTS (SELECT 1 FROM curriculum_supplements x WHERE x.class_id = cls.id)
       OR EXISTS (SELECT 1 FROM class_sessions s JOIN session_activities x ON x.session_id = s.id
                   WHERE s.class_id = cls.id) THEN
      RAISE EXCEPTION 'this class has started its curriculum' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE class_curriculum_adoptions SET valid_to = now() WHERE class_id = cls.id AND valid_to IS NULL;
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
