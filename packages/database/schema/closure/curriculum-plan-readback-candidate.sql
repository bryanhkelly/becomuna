-- Disposable-only native import readback. No runtime grant or release authority.
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'curriculum readback requires disposable database';
  END IF;
END $guard$;

CREATE FUNCTION becomuna_auth.read_curriculum_plan_candidate(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  inventory jsonb;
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
  ), expected AS (
    SELECT k.asset_key,(a->>'id')::uuid AS activity_id,
      (l->>'id')::uuid AS lesson_id,(u->>'id')::uuid AS unit_id,
      (c->>'courseVersionId')::uuid AS version_id,(c->>'courseId')::uuid AS course_id,
      a->>'kind' AS activity_kind,
      'course/'||(c->>'externalKey')||'/module/'||(u->>'externalKey')
        ||'/lesson/'||(l->>'externalKey')||'/activity/'||(a->>'externalKey') AS external_key
    FROM jsonb_array_elements(plan_row.report->'compiled'->'candidates') c
    CROSS JOIN LATERAL jsonb_array_elements(c->'units') u
    CROSS JOIN LATERAL jsonb_array_elements(u->'lessons') l
    CROSS JOIN LATERAL jsonb_array_elements(l->'activities') a
    CROSS JOIN LATERAL jsonb_array_elements_text(a->'plannedAssetKeys') k(asset_key)
  ), placement_counts AS (
    SELECT e.asset_key,count(*) AS expected_count,
      count(*) FILTER (WHERE r.activity_id IS NOT NULL AND nc.id IS NOT NULL
        AND EXISTS(SELECT 1 FROM activity_assets aa
          WHERE aa.activity_id=e.activity_id AND aa.asset_id=(b.item->>'assetId')::uuid))
        AS linked_count
    FROM expected e
    LEFT JOIN batch_items b ON b.item->>'assetKey'=e.asset_key
    LEFT JOIN curriculum_external_refs r ON r.import_id=p_import
      AND r.external_key=e.external_key AND r.activity_id=e.activity_id
    LEFT JOIN activities na ON na.id=r.activity_id AND na.lesson_id=e.lesson_id
      AND na.kind=e.activity_kind
    LEFT JOIN lessons nl ON nl.id=na.lesson_id AND nl.unit_id=e.unit_id
    LEFT JOIN course_units nu ON nu.id=nl.unit_id AND nu.course_version_id=e.version_id
    LEFT JOIN course_versions nv ON nv.id=nu.course_version_id AND nv.course_id=e.course_id
      AND nv.state='draft'
    LEFT JOIN courses nc ON nc.id=nv.course_id AND nc.publisher_id=publisher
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
    'bytesReverified',false,'editorialApproved',false
  ) ORDER BY r.position),'[]'::jsonb) INTO inventory
  FROM requirements r
  LEFT JOIN batch_items b ON b.item->>'assetKey'=r.requirement->>'key'
    AND b.item->>'kind'=r.requirement->>'kind'
  LEFT JOIN placement_counts pc ON pc.asset_key=r.requirement->>'key';
  RETURN jsonb_build_object(
    'importId',plan_row.id,'packageKey',plan_row.report->>'packageKey',
    'planDigest',plan_row.report->>'planDigest','revision',plan_row.report->'revision',
    'plan',plan_row.report->'plan','sourceRightsCurrent',source_current,
    'inventory',inventory,'publicationAuthorized',false,'releaseBlocked',true);
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_plan_candidate(uuid,text,uuid,uuid)
  FROM PUBLIC,becomuna_app;
DO $acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_plan_candidate(uuid,text,uuid,uuid)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
