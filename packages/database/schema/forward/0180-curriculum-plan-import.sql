-- 0180-curriculum-plan-import: Curriculum Studio plan import.
-- A person with organization catalog authority imports a managed
-- curriculum-plan/v1 file as private native course drafts, then loads reading
-- and video content into the planned activities. An import never publishes.
-- First plan revision only. Existing tables; adds functions and one trigger.

-- ---------------------------------------------------------------------------
-- 1. An imported course is never published by an ordinary command.
-- ---------------------------------------------------------------------------
-- An import is a private draft. Until delivery readiness and editorial review
-- of its content are accepted, no command may publish it.
CREATE FUNCTION becomuna_auth.guard_curriculum_plan_scaffold_release()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  IF NEW.state='published' AND OLD.state IS DISTINCT FROM NEW.state
    AND EXISTS (
      SELECT 1 FROM curriculum_external_refs r
      JOIN curriculum_imports i ON i.id=r.import_id
      WHERE r.course_version_id=NEW.id AND i.format='curriculum-plan/v1'
    ) THEN
    RAISE EXCEPTION 'imported curriculum release is not activated'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER curriculum_plan_scaffold_release_guard
BEFORE UPDATE OF state ON public.course_versions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_curriculum_plan_scaffold_release();

-- ---------------------------------------------------------------------------
-- 2. Import a plan as private native drafts.
-- ---------------------------------------------------------------------------
-- The API reads and verifies the managed plan file and compiles it; the
-- database rechecks authority, file metadata and rights in the transaction.

-- Lock the exact owned upload, asset and grant records before accepting the
-- native mutation. Metadata is not a substitute for service-side byte checks.
CREATE FUNCTION becomuna_auth.require_curriculum_managed_assets(
  p_publisher uuid,p_assets jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  IF p_publisher IS NULL OR jsonb_typeof(p_assets) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_assets) NOT BETWEEN 1 AND 22 THEN
    RAISE EXCEPTION 'invalid managed content inventory' USING ERRCODE='check_violation';
  END IF;
  -- Deterministic lock order across an entire batch, not caller item order.
  PERFORM 1 FROM assets a WHERE a.owner_id=p_publisher AND a.id IN (
    SELECT (e->>'assetId')::uuid FROM jsonb_array_elements(p_assets) e)
    ORDER BY a.id FOR SHARE;
  PERFORM 1 FROM file_upload_intents f WHERE f.organization_id=p_publisher AND f.id IN (
    SELECT (e->>'assetId')::uuid FROM jsonb_array_elements(p_assets) e)
    ORDER BY f.id FOR SHARE;
  PERFORM 1 FROM asset_rights_grants g WHERE g.grantee_id=p_publisher AND g.id IN (
    SELECT (e->>'rightsGrantId')::uuid FROM jsonb_array_elements(p_assets) e)
    ORDER BY g.id FOR SHARE;
  IF EXISTS(
    SELECT 1 FROM jsonb_array_elements(p_assets) e
    WHERE becomuna_auth.knowledge_source_rights_valid(
      p_publisher,(e->>'assetId')::uuid,e->>'digest',(e->>'rightsGrantId')::uuid
    ) IS DISTINCT FROM true
    OR NOT EXISTS(
      SELECT 1 FROM file_upload_intents f JOIN assets a ON a.id=f.activated_asset_id
      WHERE f.id=(e->>'assetId')::uuid AND f.activated_asset_id=f.id
        AND f.organization_id=p_publisher AND f.state='verified'
        AND f.sha256=e->>'digest' AND f.content_type=a.mime_type
        AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
        AND (e->>'operationId' IS NULL OR f.operation_id=(e->>'operationId')::uuid)
    )
  ) THEN
    RAISE EXCEPTION 'managed content or instruction rights unavailable'
      USING ERRCODE='insufficient_privilege';
  END IF;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_managed_assets(uuid,jsonb)
  FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.scaffold_curriculum_plan(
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
  prior curriculum_imports%ROWTYPE;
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
    OR p_plan->>'revision' IS DISTINCT FROM '1'
    OR p_compiled->>'revision' IS DISTINCT FROM '1'
    OR p_compiled->>'structurallyComplete' IS DISTINCT FROM 'true'
    OR p_compiled->>'persisted' IS DISTINCT FROM 'false'
    OR p_compiled->>'publicationAuthorized' IS DISTINCT FROM 'false'
    OR COALESCE(p_compiled->>'planDigest','') !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_compiled->'candidates') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_plan->'courses') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid initial curriculum scaffold' USING ERRCODE='check_violation';
  END IF;
  IF jsonb_array_length(p_compiled->'candidates') NOT BETWEEN 1 AND 200
    OR jsonb_array_length(p_compiled->'candidates')<>jsonb_array_length(p_plan->'courses') THEN
    RAISE EXCEPTION 'invalid course inventory' USING ERRCODE='check_violation';
  END IF;
  package_key:=p_plan->>'packageKey';
  IF COALESCE(package_key,'') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
    OR p_compiled->>'packageKey' IS DISTINCT FROM package_key THEN
    RAISE EXCEPTION 'invalid package identity' USING ERRCODE='check_violation';
  END IF;
  source_system_key:='curriculum-plan/v1/'||package_key;
  -- Same publisher/package is serialized even when conflicting digests differ.
  PERFORM pg_advisory_xact_lock(hashtextextended(publisher::text||'/'||source_system_key,0));
  receipt:=jsonb_build_object(
    'packageKey',package_key,'revision',1,'planDigest',p_compiled->>'planDigest',
    'plan',p_plan,'compiled',p_compiled,'sourceRightsGrantId',p_rights_grant,
    'releaseBlocked',true);
  SELECT * INTO prior FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key;
  IF FOUND THEN
    IF prior.format='curriculum-plan/v1' AND prior.state='imported'
      AND prior.source_asset_id=p_source_asset AND prior.digest=p_source_digest
      AND prior.report=receipt THEN
      RETURN jsonb_build_object('importId',prior.id,'state','imported',
        'releaseBlocked',true,'replayed',true);
    END IF;
    RAISE EXCEPTION 'curriculum package revision conflict' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
    VALUES(p_import,publisher,p_source_asset,'curriculum-plan/v1',source_system_key,
      p_source_digest,'validated',receipt);
  FOR course IN SELECT value FROM jsonb_array_elements(p_compiled->'candidates') LOOP
    IF COALESCE(course->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
      OR course->>'revision' IS DISTINCT FROM '1'
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_plan->'courses') item
        WHERE item->>'key'=course->>'externalKey' AND item->>'title'=course->>'title') THEN
      RAISE EXCEPTION 'invalid compiled course' USING ERRCODE='check_violation';
    END IF;
    course_id:=(course->>'courseId')::uuid;
    version_id:=(course->>'courseVersionId')::uuid;
    -- Never adopt an arbitrary pre-existing native record or the old partial replay path.
    IF EXISTS(SELECT 1 FROM courses c WHERE c.id=course_id)
      OR EXISTS(SELECT 1 FROM course_versions v WHERE v.id=version_id) THEN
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
      course->>'title',course->>'code',1,course->'units');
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
      jsonb_build_object('actorId',actor_id,'publisherId',publisher,'packageKey',package_key));
  RETURN jsonb_build_object('importId',p_import,'state','imported',
    'releaseBlocked',true,'replayed',false);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_curriculum_plan_scaffold_release()
  FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.scaffold_curriculum_plan(uuid,text,uuid,uuid,uuid,text,uuid,jsonb,jsonb)
  FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Load reading and video content into the planned activities.
-- ---------------------------------------------------------------------------
-- Internal common placement reconciliation. The caller owns authorization;
-- retain missing mappings in the result rather than silently dropping them.
CREATE FUNCTION becomuna_auth.curriculum_plan_placements(
  p_import uuid,p_publisher uuid
) RETURNS TABLE(asset_key text,activity_id uuid,activity_kind text,placement_valid boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
  WITH expected AS (
    SELECT k.asset_key,(a->>'id')::uuid AS activity_id,
      (l->>'id')::uuid AS lesson_id,(u->>'id')::uuid AS unit_id,
      (c->>'courseVersionId')::uuid AS version_id,(c->>'courseId')::uuid AS course_id,
      a->>'kind' AS activity_kind,
      'course/'||(c->>'externalKey') AS course_key,
      'course/'||(c->>'externalKey')||'/module/'||(u->>'externalKey')
        ||'/lesson/'||(l->>'externalKey') AS lesson_key,
      'course/'||(c->>'externalKey')||'/module/'||(u->>'externalKey')
        ||'/lesson/'||(l->>'externalKey')||'/activity/'||(a->>'externalKey') AS activity_key
    FROM curriculum_imports i
    CROSS JOIN LATERAL jsonb_array_elements(i.report->'compiled'->'candidates') c
    CROSS JOIN LATERAL jsonb_array_elements(c->'units') u
    CROSS JOIN LATERAL jsonb_array_elements(u->'lessons') l
    CROSS JOIN LATERAL jsonb_array_elements(l->'activities') a
    CROSS JOIN LATERAL jsonb_array_elements_text(a->'plannedAssetKeys') k(asset_key)
    WHERE i.id=p_import AND i.owner_id=p_publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported'
  )
  SELECT e.asset_key,e.activity_id,e.activity_kind,
    (ar.activity_id IS NOT NULL AND lr.lesson_id IS NOT NULL
      AND cr.course_version_id IS NOT NULL AND nc.id IS NOT NULL) AS placement_valid
  FROM expected e
  LEFT JOIN curriculum_external_refs ar ON ar.import_id=p_import
    AND ar.external_key=e.activity_key AND ar.activity_id=e.activity_id
  LEFT JOIN curriculum_external_refs lr ON lr.import_id=p_import
    AND lr.external_key=e.lesson_key AND lr.lesson_id=e.lesson_id
  LEFT JOIN curriculum_external_refs cr ON cr.import_id=p_import
    AND cr.external_key=e.course_key AND cr.course_version_id=e.version_id
  LEFT JOIN activities na ON na.id=ar.activity_id AND na.lesson_id=e.lesson_id
    AND na.kind=e.activity_kind
  LEFT JOIN lessons nl ON nl.id=na.lesson_id AND nl.unit_id=e.unit_id
  LEFT JOIN course_units nu ON nu.id=nl.unit_id AND nu.course_version_id=e.version_id
  LEFT JOIN course_versions nv ON nv.id=nu.course_version_id AND nv.course_id=e.course_id
    AND nv.state='draft'
  LEFT JOIN courses nc ON nc.id=nv.course_id AND nc.publisher_id=p_publisher;
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_placements(uuid,uuid)
  FROM PUBLIC,becomuna_app;

-- Initial fulfillment only: immutable batch receipts in existing import records.
-- The trusted service must verify managed source bytes before invoking this.
CREATE FUNCTION becomuna_auth.fulfill_curriculum_content(
  p_session uuid,p_digest text,p_operation uuid,p_plan_import uuid,
  p_batch_import uuid,p_batch_asset uuid,p_batch_source_digest text,
  p_batch_grant uuid,p_batch jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid;
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  prior curriculum_imports%ROWTYPE;
  batch_key text;
  source_system_key text;
  item jsonb;
  requirement jsonb;
  v_asset_key text;
  asset_id_new uuid;
  asset_mime text;
  target record;
  receipt jsonb;
  linked_count integer:=0;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog')
    OR NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,p_batch_asset,p_batch_source_digest,p_batch_grant)
    OR NOT EXISTS(SELECT 1 FROM assets a WHERE a.id=p_batch_asset
      AND a.mime_type='application/json') THEN
    RAISE EXCEPTION 'curriculum fulfillment unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  -- Serialize all batches for one plan. Do not mutate the original scaffold receipt.
  SELECT * INTO plan_row FROM curriculum_imports i
    WHERE i.id=p_plan_import AND i.owner_id=publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported' FOR UPDATE;
  IF NOT FOUND OR NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,plan_row.source_asset_id,plan_row.digest,
      (plan_row.report->>'sourceRightsGrantId')::uuid) THEN
    RAISE EXCEPTION 'curriculum fulfillment unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_batch_import IS NULL OR p_batch IS NULL
    OR octet_length(p_batch::text)>8000000
    OR p_batch->>'schemaVersion' IS DISTINCT FROM 'curriculum-content-batch/v1'
    OR p_batch->>'packageKey' IS DISTINCT FROM plan_row.report->>'packageKey'
    OR p_batch->>'planRevision' IS DISTINCT FROM plan_row.report->>'revision'
    OR p_batch->>'planDigest' IS DISTINCT FROM plan_row.report->>'planDigest'
    OR jsonb_typeof(p_batch->'assets') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'batch does not match imported plan' USING ERRCODE='check_violation';
  END IF;
  IF jsonb_array_length(p_batch->'assets') NOT BETWEEN 1 AND 20
    OR (SELECT count(DISTINCT e->>'assetKey') FROM jsonb_array_elements(p_batch->'assets') e)
       <>jsonb_array_length(p_batch->'assets') THEN
    RAISE EXCEPTION 'invalid or duplicate batch entries' USING ERRCODE='check_violation';
  END IF;
  batch_key:=p_batch->>'batchKey';
  IF COALESCE(batch_key,'') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$' THEN
    RAISE EXCEPTION 'invalid batch key' USING ERRCODE='check_violation';
  END IF;
  source_system_key:='curriculum-content-batch/v1/'||p_plan_import::text||'/'||batch_key;
  receipt:=jsonb_build_object('planImportId',p_plan_import,'batch',p_batch,
    'sourceRightsGrantId',p_batch_grant,'releaseBlocked',true);
  SELECT * INTO prior FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key;
  IF FOUND AND (prior.format IS DISTINCT FROM 'curriculum-content-batch/v1'
    OR prior.state IS DISTINCT FROM 'imported'
    OR prior.source_asset_id IS DISTINCT FROM p_batch_asset
    OR prior.digest IS DISTINCT FROM p_batch_source_digest
    OR prior.report IS DISTINCT FROM receipt) THEN
    RAISE EXCEPTION 'content batch conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.require_curriculum_managed_assets(publisher,
    jsonb_build_array(
      jsonb_build_object('assetId',plan_row.source_asset_id,'digest',plan_row.digest,
        'rightsGrantId',plan_row.report->>'sourceRightsGrantId'),
      jsonb_build_object('assetId',p_batch_asset,'digest',p_batch_source_digest,
        'rightsGrantId',p_batch_grant,'operationId',p_operation)
    ) || (SELECT jsonb_agg(e||jsonb_build_object('operationId',p_operation))
      FROM jsonb_array_elements(p_batch->'assets') e));
  IF (SELECT sum(f.byte_size::bigint)
    FROM jsonb_array_elements(p_batch->'assets') e
    JOIN file_upload_intents f ON f.id=(e->>'assetId')::uuid)>209715200 THEN
    RAISE EXCEPTION 'content verification byte budget exceeded' USING ERRCODE='check_violation';
  END IF;
  -- Preflight every item before any native links are created, including replays.
  FOR item IN SELECT value FROM jsonb_array_elements(p_batch->'assets') LOOP
    v_asset_key:=item->>'assetKey';
    SELECT value INTO requirement FROM jsonb_array_elements(plan_row.report->'plan'->'assets')
      WHERE value->>'key'=v_asset_key;
    IF NOT FOUND OR requirement->>'kind' IS DISTINCT FROM item->>'kind'
      OR COALESCE(item->>'digest','') !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'unplanned or mismatched content' USING ERRCODE='check_violation';
    END IF;
    asset_id_new:=(item->>'assetId')::uuid;
    IF NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,asset_id_new,item->>'digest',(item->>'rightsGrantId')::uuid) THEN
      RAISE EXCEPTION 'content rights unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT a.mime_type INTO asset_mime FROM assets a WHERE a.id=asset_id_new;
    -- Initial native link support deliberately limited to reading and video.
    IF NOT COALESCE((item->>'kind'='reading' AND asset_mime IN ('application/pdf','text/plain','text/html'))
      OR (item->>'kind'='video' AND asset_mime IN ('video/mp4','video/webm')),false) THEN
      RAISE EXCEPTION 'content kind or MIME not supported by initial fulfillment' USING ERRCODE='check_violation';
    END IF;
    -- Every planned placement must resolve to its exact native hierarchy.
    -- A receipt alone is insufficient for a successful replay.
    IF NOT EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
    ) OR EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key AND (
        NOT p.placement_valid OR p.activity_kind IS DISTINCT FROM item->>'kind'
        OR (prior.id IS NOT NULL AND NOT EXISTS(
          SELECT 1 FROM activity_assets aa WHERE aa.activity_id=p.activity_id
            AND aa.asset_id=asset_id_new))
      )
    ) THEN
      RAISE EXCEPTION 'incomplete native placement requires reconciliation' USING ERRCODE='check_violation';
    END IF;
    IF prior.id IS NULL AND EXISTS(
      SELECT 1 FROM curriculum_imports i
      CROSS JOIN LATERAL jsonb_array_elements(i.report->'batch'->'assets') e
      WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
        AND i.state='imported' AND i.report->>'planImportId'=p_plan_import::text
        AND e->>'assetKey'=v_asset_key
    ) THEN
      RAISE EXCEPTION 'planned asset already fulfilled; revision required' USING ERRCODE='unique_violation';
    END IF;
  END LOOP;
  IF prior.id IS NOT NULL THEN
    RETURN jsonb_build_object('importId',prior.id,'replayed',true,'releaseBlocked',true);
  END IF;
  INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
    VALUES(p_batch_import,publisher,p_batch_asset,'curriculum-content-batch/v1',source_system_key,
      p_batch_source_digest,'validated',receipt);
  FOR item IN SELECT value FROM jsonb_array_elements(p_batch->'assets') LOOP
    v_asset_key:=item->>'assetKey';
    asset_id_new:=(item->>'assetId')::uuid;
    -- Resolve placements from the persisted compiler report and native mapping,
    -- never from caller-provided target UUIDs. Preserve unrelated native assets.
    FOR target IN
      SELECT DISTINCT p.activity_id,p.placement_valid,p.activity_kind
      FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
      ORDER BY p.activity_id
    LOOP
      IF NOT target.placement_valid OR target.activity_kind IS DISTINCT FROM item->>'kind' THEN
        RAISE EXCEPTION 'incomplete native placement requires reconciliation' USING ERRCODE='check_violation';
      END IF;
      -- Lock native activity before selecting the append position.
      PERFORM 1 FROM activities a WHERE a.id=target.activity_id FOR UPDATE;
      IF NOT EXISTS(SELECT 1 FROM activity_assets aa WHERE aa.activity_id=target.activity_id
          AND aa.asset_id=asset_id_new) THEN
        INSERT INTO activity_assets(id,activity_id,asset_id,position)
        SELECT gen_random_uuid(),target.activity_id,asset_id_new,COALESCE(max(aa.position),0)+1
          FROM activity_assets aa WHERE aa.activity_id=target.activity_id;
        linked_count:=linked_count+1;
      ELSE
        RAISE EXCEPTION 'existing native content requires reconciliation' USING ERRCODE='unique_violation';
      END IF;
    END LOOP;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no eligible native activity for planned asset' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  UPDATE curriculum_imports SET state='imported' WHERE id=p_batch_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.content_fulfilled','curriculum_import',p_batch_import,now(),
      jsonb_build_object('actorId',actor_id,'planImportId',p_plan_import,'linkedCount',linked_count));
  RETURN jsonb_build_object('importId',p_batch_import,'replayed',false,
    'linkedCount',linked_count,'releaseBlocked',true);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_curriculum_content(uuid,text,uuid,uuid,uuid,uuid,text,uuid,jsonb)
  FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. Read an import and list an operation's imports.
-- ---------------------------------------------------------------------------
-- Placement is read from the native records, not trusted from a receipt.
CREATE FUNCTION becomuna_auth.read_curriculum_plan(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  inventory jsonb;
  courses_read jsonb;
  source_current boolean;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  SELECT * INTO plan_row FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  source_current:=becomuna_auth.knowledge_source_rights_valid(
    publisher,plan_row.source_asset_id,plan_row.digest,
    (plan_row.report->>'sourceRightsGrantId')::uuid);

  WITH requirements AS (
    SELECT value AS requirement, ordinality AS position
    FROM jsonb_array_elements(plan_row.report->'plan'->'assets') WITH ORDINALITY
  ), batch_items AS (
    SELECT i.id AS batch_id,i.source_asset_id,i.digest AS source_digest,
      (i.report->>'sourceRightsGrantId')::uuid AS source_grant,e AS item
    FROM curriculum_imports i
    CROSS JOIN LATERAL jsonb_array_elements(i.report->'batch'->'assets') e
    WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
      AND i.state='imported' AND i.report->>'planImportId'=p_import::text
      AND i.report->'batch'->>'planDigest'=plan_row.report->>'planDigest'
      AND i.report->'batch'->>'planRevision'=plan_row.report->>'revision'
      AND i.report->'batch'->>'packageKey'=plan_row.report->>'packageKey'
  ), placement_counts AS (
    SELECT e.asset_key,count(*) AS expected_count,
      count(*) FILTER (WHERE e.placement_valid
        AND EXISTS(SELECT 1 FROM activity_assets aa
          WHERE aa.activity_id=e.activity_id AND aa.asset_id=(b.item->>'assetId')::uuid))
        AS linked_count,
      bool_and(e.placement_valid AND e.activity_kind=r.requirement->>'kind') AS kind_matches
    FROM becomuna_auth.curriculum_plan_placements(p_import,publisher) e
    JOIN requirements r ON r.requirement->>'key'=e.asset_key
    LEFT JOIN batch_items b ON b.item->>'assetKey'=e.asset_key
    GROUP BY e.asset_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'assetKey',r.requirement->>'key','kind',r.requirement->>'kind',
    'assetId',b.item->>'assetId','digest',b.item->>'digest','batchImportId',b.batch_id,
    'receiptPresent',b.batch_id IS NOT NULL,
    'managedActivationVerified',EXISTS(SELECT 1 FROM file_upload_intents f
      WHERE f.activated_asset_id=(b.item->>'assetId')::uuid
        AND f.organization_id=publisher AND f.state='verified'
        AND f.sha256=b.item->>'digest' AND f.recipient_id IS NULL
        AND f.assignment_revision_id IS NULL),
    'rightsCurrent',COALESCE(source_current
      AND becomuna_auth.knowledge_source_rights_valid(
        publisher,b.source_asset_id,b.source_digest,b.source_grant)
      AND becomuna_auth.knowledge_source_rights_valid(
        publisher,(b.item->>'assetId')::uuid,b.item->>'digest',
        (b.item->>'rightsGrantId')::uuid),false),
    'expectedPlacements',COALESCE(pc.expected_count,0),
    'linkedPlacements',COALESCE(pc.linked_count,0),
    'nativePlacementComplete',COALESCE(pc.expected_count>0
      AND pc.expected_count=pc.linked_count,false),
    'loadable',COALESCE(r.requirement->>'kind' IN ('reading','video')
      AND pc.kind_matches AND b.batch_id IS NULL,false),
    'bytesReverified',false,'editorialApproved',false
  ) ORDER BY r.position),'[]'::jsonb) INTO inventory
  FROM requirements r
  LEFT JOIN batch_items b ON b.item->>'assetKey'=r.requirement->>'key'
    AND b.item->>'kind'=r.requirement->>'kind'
  LEFT JOIN placement_counts pc ON pc.asset_key=r.requirement->>'key';
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'key',c.value->>'externalKey','courseId',v.course_id,'courseVersionId',v.id,
    'title',v.title,'state',v.state,
    'unitCount',(SELECT count(*) FROM course_units u WHERE u.course_version_id=v.id),
    'lessonCount',(SELECT count(*) FROM course_units u
      JOIN lessons l ON l.unit_id=u.id WHERE u.course_version_id=v.id),
    'activityCount',(SELECT count(*) FROM course_units u JOIN lessons l ON l.unit_id=u.id
      JOIN activities a ON a.lesson_id=l.id WHERE u.course_version_id=v.id)
  ) ORDER BY c.ordinality),'[]'::jsonb) INTO courses_read
  FROM jsonb_array_elements(plan_row.report->'compiled'->'candidates') WITH ORDINALITY c
  JOIN curriculum_external_refs ref ON ref.import_id=plan_row.id
    AND ref.external_key='course/'||(c.value->>'externalKey')
  JOIN course_versions v ON v.id=ref.course_version_id;
  RETURN jsonb_build_object(
    'importId',plan_row.id,'publisherId',publisher,'packageKey',plan_row.report->>'packageKey',
    'planDigest',plan_row.report->>'planDigest','revision',plan_row.report->'revision',
    'plan',plan_row.report->'plan','sourceRightsCurrent',source_current,
    'createdAt',plan_row.created_at,'courses',courses_read,'inventory',inventory,'publicationAuthorized',false,'releaseBlocked',true);
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_plan(uuid,text,uuid,uuid)
  FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.list_curriculum_plan_imports(
  p_session uuid,p_digest text,p_operation uuid
) RETURNS TABLE(import_id uuid,package_key text,title text,revision integer,
  course_count integer,asset_count integer,loaded_count integer,created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  publisher uuid;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum imports unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  RETURN QUERY
    SELECT i.id,i.report->>'packageKey',i.report->'plan'->>'title',
      (i.report->>'revision')::integer,
      jsonb_array_length(i.report->'plan'->'courses'),
      jsonb_array_length(i.report->'plan'->'assets'),
      (SELECT COALESCE(sum(jsonb_array_length(b.report->'batch'->'assets')),0)::integer
        FROM curriculum_imports b
        WHERE b.owner_id=publisher AND b.format='curriculum-content-batch/v1'
          AND b.state='imported' AND b.report->>'planImportId'=i.id::text),
      i.created_at
    FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.format='curriculum-plan/v1' AND i.state='imported'
    ORDER BY i.created_at DESC,i.id
    LIMIT 200;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.list_curriculum_plan_imports(uuid,text,uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.scaffold_curriculum_plan(uuid,text,uuid,uuid,uuid,text,uuid,jsonb,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.fulfill_curriculum_content(uuid,text,uuid,uuid,uuid,uuid,text,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_curriculum_plan(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_curriculum_plan_imports(uuid,text,uuid) TO becomuna_app;
