-- Unallocated candidate for a disposable rehearsal only. No runtime grant.
-- Initial plan revision only: revision/fulfillment/release are subsequent slices.
-- The trusted API must resolve managed bytes and run the portable-plan compiler.
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'curriculum scaffold candidate requires disposable database';
  END IF;
END $guard$;

-- Fail closed even if an existing ordinary publication command is used.
-- Do not remove until the canonical delivery/asset readiness gate is accepted.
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

-- Lock the exact owned upload, asset and grant records before accepting the
-- native mutation. Metadata is not a substitute for service-side byte checks.
CREATE FUNCTION becomuna_auth.require_curriculum_managed_assets_candidate(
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
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_managed_assets_candidate(uuid,jsonb)
  FROM PUBLIC,becomuna_app;
DO $acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_managed_assets_candidate(uuid,jsonb)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;

CREATE FUNCTION becomuna_auth.scaffold_curriculum_plan_candidate(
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
  PERFORM becomuna_auth.require_curriculum_managed_assets_candidate(publisher,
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
REVOKE ALL ON FUNCTION becomuna_auth.scaffold_curriculum_plan_candidate(uuid,text,uuid,uuid,uuid,text,uuid,jsonb,jsonb)
  FROM PUBLIC,becomuna_app;
DO $acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_curriculum_plan_scaffold_release()
      FROM becomuna_api_runtime;
    REVOKE ALL ON FUNCTION becomuna_auth.scaffold_curriculum_plan_candidate(uuid,text,uuid,uuid,uuid,text,uuid,jsonb,jsonb)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;

-- Internal common placement reconciliation. The caller owns authorization;
-- retain missing mappings in the result rather than silently dropping them.
CREATE FUNCTION becomuna_auth.curriculum_plan_placements_candidate(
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
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_placements_candidate(uuid,uuid)
  FROM PUBLIC,becomuna_app;
DO $acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_placements_candidate(uuid,uuid)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
