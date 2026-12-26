-- 0185-curriculum-plan-content-kinds
-- Imported plans can load readings, videos, guides, presentations,
-- assessments, images, audio, transcripts and captions. A file loads when
-- its activity can hold that kind. Existing reading and video loading stays.

CREATE FUNCTION becomuna_auth.curriculum_plan_kind_loadable(p_kind text)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_kind IN (
    'reading','video','guide','presentation','assessment','image',
    'audio','transcript','captions','activity','other'
  );
$$;

CREATE FUNCTION becomuna_auth.curriculum_plan_content_type_allowed(p_kind text, p_mime text)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE p_kind
    WHEN 'reading' THEN p_mime IN ('application/pdf','text/plain','text/html')
    WHEN 'guide' THEN p_mime IN ('application/pdf','text/plain','text/html')
    WHEN 'transcript' THEN p_mime IN ('application/pdf','text/plain','text/html')
    WHEN 'assessment' THEN p_mime IN ('application/pdf','text/plain','text/html')
    WHEN 'captions' THEN p_mime IN ('text/vtt','text/plain')
    WHEN 'presentation' THEN p_mime IN (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    )
    WHEN 'image' THEN p_mime IN ('image/png','image/jpeg','image/webp')
    WHEN 'video' THEN p_mime IN ('video/mp4','video/webm')
    WHEN 'audio' THEN p_mime IN ('audio/mpeg','audio/mp4','audio/webm')
    WHEN 'activity' THEN p_mime IN ('application/pdf','text/plain','text/html','image/png','image/jpeg')
    WHEN 'other' THEN p_mime IN ('application/pdf','text/plain','text/html','image/png','image/jpeg')
    ELSE false
  END;
$$;

CREATE FUNCTION becomuna_auth.curriculum_plan_placement_accepts(p_activity_kind text, p_asset_kind text)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE
    WHEN p_activity_kind = 'reading' THEN p_asset_kind IN ('reading','guide','transcript','captions','assessment')
    WHEN p_activity_kind = 'video' THEN p_asset_kind IN ('video','audio')
    WHEN p_activity_kind IN ('exercise','discussion','project','practice','other')
      THEN p_asset_kind IN ('presentation','image','guide','assessment','activity','other','reading')
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_kind_loadable(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_content_type_allowed(text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_placement_accepts(text,text) FROM PUBLIC;


CREATE OR REPLACE FUNCTION becomuna_auth.fulfill_curriculum_content(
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
    -- A planned file loads when its kind and stored type can be delivered.
    IF becomuna_auth.curriculum_plan_content_type_allowed(item->>'kind', asset_mime) IS NOT TRUE THEN
      RAISE EXCEPTION 'content kind or MIME not supported' USING ERRCODE='check_violation';
    END IF;
    -- Every planned placement must resolve to its exact native hierarchy.
    -- A receipt alone is insufficient for a successful replay.
    IF NOT EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
    ) OR EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key AND (
        NOT p.placement_valid OR becomuna_auth.curriculum_plan_placement_accepts(p.activity_kind, item->>'kind') IS NOT TRUE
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
      IF NOT target.placement_valid OR becomuna_auth.curriculum_plan_placement_accepts(target.activity_kind, item->>'kind') IS NOT TRUE THEN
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

CREATE OR REPLACE FUNCTION becomuna_auth.read_curriculum_plan(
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
      bool_and(e.placement_valid AND becomuna_auth.curriculum_plan_placement_accepts(e.activity_kind, r.requirement->>'kind')) AS kind_matches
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
    'loadable',COALESCE(becomuna_auth.curriculum_plan_kind_loadable(r.requirement->>'kind')
      AND pc.kind_matches AND COALESCE(pc.expected_count,0)>0 AND b.batch_id IS NULL,false),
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

CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_plan_release_state(
  p_import uuid,p_publisher uuid,p_course_version uuid DEFAULT NULL
) RETURNS TABLE(course_version_id uuid,course_state text,content_digest text,
  ready boolean,blockers jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
  WITH plan_import AS (
    SELECT i.id,i.report,becomuna_auth.knowledge_source_rights_valid(
        p_publisher,i.source_asset_id,i.digest,
        (i.report->>'sourceRightsGrantId')::uuid) IS TRUE AS rights_current
    FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=p_publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported'
  ), course AS (
    SELECT v.id,v.state,v.title,c.item AS planned
    FROM plan_import p
    CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'courses') c(item)
    JOIN curriculum_external_refs r ON r.import_id=p.id
      AND r.external_key='course/'||(c.item->>'key')
    JOIN course_versions v ON v.id=r.course_version_id
    WHERE p_course_version IS NULL OR v.id=p_course_version
  ), loaded AS (
    SELECT x->>'assetKey' AS asset_key,(x->>'assetId')::uuid AS asset_id,
      (becomuna_auth.knowledge_source_rights_valid(p_publisher,b.source_asset_id,
          b.digest,(b.report->>'sourceRightsGrantId')::uuid)
        AND becomuna_auth.knowledge_source_rights_valid(p_publisher,
          (x->>'assetId')::uuid,x->>'digest',(x->>'rightsGrantId')::uuid)
        AND EXISTS(SELECT 1 FROM file_upload_intents f
          WHERE f.activated_asset_id=(x->>'assetId')::uuid
            AND f.organization_id=p_publisher AND f.state='verified'
            AND f.sha256=x->>'digest' AND f.recipient_id IS NULL
            AND f.assignment_revision_id IS NULL)) IS TRUE AS rights_current
    FROM plan_import p
    JOIN curriculum_imports b ON b.owner_id=p_publisher
      AND b.format='curriculum-content-batch/v1' AND b.state='imported'
      AND b.report->>'planImportId'=p.id::text
      AND b.report->'batch'->>'planDigest'=p.report->>'planDigest'
    CROSS JOIN LATERAL jsonb_array_elements(b.report->'batch'->'assets') x
  ), placed AS (
    SELECT u.course_version_id,e.asset_key,
      bool_and(e.placement_valid AND EXISTS(SELECT 1 FROM activity_assets aa
        WHERE aa.activity_id=e.activity_id AND aa.asset_id=l.asset_id)) AS linked,
      bool_and(becomuna_auth.curriculum_plan_placement_accepts(e.activity_kind, a.item->>'kind')) AS kind_matches
    FROM becomuna_auth.curriculum_plan_placements(p_import,p_publisher) e
    JOIN activities n ON n.id=e.activity_id
    JOIN lessons nl ON nl.id=n.lesson_id
    JOIN course_units u ON u.id=nl.unit_id
    JOIN course c ON c.id=u.course_version_id
    CROSS JOIN plan_import p
    CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'assets') a(item)
    LEFT JOIN loaded l ON l.asset_key=e.asset_key
    WHERE a.item->>'key'=e.asset_key
    GROUP BY u.course_version_id,e.asset_key
  ), required AS (
    SELECT DISTINCT c.id,k.asset_key
    FROM course c
    CROSS JOIN LATERAL jsonb_array_elements(
      COALESCE(c.planned->'deliveryPlans','[]'::jsonb)) d
    CROSS JOIN LATERAL jsonb_array_elements_text(
      COALESCE(d->'requiredAssetKeys','[]'::jsonb)) k(asset_key)
  ), blocked AS (
    SELECT c.id,NULL::text AS asset_key,'plan_rights_lapsed' AS reason
      FROM course c CROSS JOIN plan_import p WHERE NOT p.rights_current
    UNION ALL
    SELECT c.id,NULL,'no_delivery_plan' FROM course c
      WHERE COALESCE(jsonb_array_length(c.planned->'deliveryPlans'),0)=0
    UNION ALL
    SELECT q.id,q.asset_key,CASE
        WHEN l.asset_key IS NULL AND becomuna_auth.curriculum_plan_kind_loadable(a.item->>'kind')
          AND pc.kind_matches THEN 'not_loaded'
        WHEN l.asset_key IS NULL THEN 'cannot_be_loaded'
        WHEN NOT l.rights_current THEN 'rights_lapsed'
        ELSE 'not_placed' END
      FROM required q
      CROSS JOIN plan_import p
      CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'assets') a(item)
      LEFT JOIN loaded l ON l.asset_key=q.asset_key
      LEFT JOIN placed pc ON pc.course_version_id=q.id AND pc.asset_key=q.asset_key
      WHERE a.item->>'key'=q.asset_key
        AND (l.rights_current AND pc.linked) IS NOT TRUE
    UNION ALL
    -- Optional content need not be loaded, but once in the course its rights count.
    SELECT pc.course_version_id,pc.asset_key,'rights_lapsed'
      FROM placed pc JOIN loaded l ON l.asset_key=pc.asset_key
      WHERE pc.linked AND NOT l.rights_current
        AND NOT EXISTS(SELECT 1 FROM required q
          WHERE q.id=pc.course_version_id AND q.asset_key=pc.asset_key)
  )
  SELECT c.id,c.state,
    encode(sha256(convert_to(jsonb_build_object(
      'planDigest',(SELECT p.report->>'planDigest' FROM plan_import p),
      'courseVersionId',c.id,'title',c.title,
      'activities',(SELECT COALESCE(jsonb_agg(jsonb_build_array(
          u.position,u.title,nl.position,nl.title,n.position,n.id,n.title,n.kind,
          n.configuration,(SELECT COALESCE(jsonb_agg(jsonb_build_array(
              aa.position,aa.asset_id,s.digest) ORDER BY aa.position,aa.asset_id),'[]'::jsonb)
            FROM activity_assets aa JOIN assets s ON s.id=aa.asset_id
            WHERE aa.activity_id=n.id))
          ORDER BY u.position,u.id,nl.position,nl.id,n.position,n.id),'[]'::jsonb)
        FROM course_units u JOIN lessons nl ON nl.unit_id=u.id
        JOIN activities n ON n.lesson_id=nl.id
        WHERE u.course_version_id=c.id)
    )::text,'UTF8')),'hex'),
    NOT EXISTS(SELECT 1 FROM blocked b WHERE b.id=c.id),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('assetKey',b.asset_key,'reason',b.reason)
        ORDER BY b.asset_key NULLS FIRST,b.reason),'[]'::jsonb)
      FROM blocked b WHERE b.id=c.id)
  FROM course c;
$fn$;

REVOKE ALL ON FUNCTION becomuna_auth.fulfill_curriculum_content(uuid,text,uuid,uuid,uuid,uuid,text,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_plan(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.fulfill_curriculum_content(uuid,text,uuid,uuid,uuid,uuid,text,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_curriculum_plan(uuid,text,uuid,uuid) TO becomuna_app;
