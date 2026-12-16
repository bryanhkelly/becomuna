-- Unallocated disposable candidate; no runtime grant or release authority.
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'curriculum fulfillment candidate requires disposable database';
  END IF;
END $guard$;

-- Initial fulfillment only: immutable batch receipts in existing import records.
-- The trusted service must verify managed source bytes before invoking this.
CREATE FUNCTION becomuna_auth.fulfill_curriculum_content_candidate(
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
  PERFORM becomuna_auth.require_curriculum_managed_assets_candidate(publisher,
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
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements_candidate(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
    ) OR EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements_candidate(p_plan_import,publisher) p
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
      FROM becomuna_auth.curriculum_plan_placements_candidate(p_plan_import,publisher) p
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
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_curriculum_content_candidate(uuid,text,uuid,uuid,uuid,uuid,text,uuid,jsonb)
  FROM PUBLIC,becomuna_app;
DO $acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.fulfill_curriculum_content_candidate(uuid,text,uuid,uuid,uuid,uuid,text,uuid,jsonb)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
