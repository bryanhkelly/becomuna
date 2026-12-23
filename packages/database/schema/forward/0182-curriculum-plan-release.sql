-- 0182-curriculum-plan-release: publish an imported course after review.
-- An imported course may be published once its required content is loaded,
-- placed and rights-current, and its latest review approves exactly the
-- content it now holds. Existing tables; functions only.

-- ---------------------------------------------------------------------------
-- 1. Placements once a course of the plan is released.
-- ---------------------------------------------------------------------------
-- A released course is immutable: content it was published without is not
-- expected in it, and later loading fills only the courses still in draft.
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_plan_placements(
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
  LEFT JOIN courses nc ON nc.id=nv.course_id AND nc.publisher_id=p_publisher
  WHERE nv.state IS NULL OR nv.state='draft' OR EXISTS(
    SELECT 1 FROM curriculum_imports b
    CROSS JOIN LATERAL jsonb_array_elements(b.report->'batch'->'assets') x
    JOIN activity_assets aa ON aa.asset_id=(x->>'assetId')::uuid
      AND aa.activity_id=e.activity_id
    WHERE b.owner_id=p_publisher AND b.format='curriculum-content-batch/v1'
      AND b.state='imported' AND b.report->>'planImportId'=p_import::text
      AND x->>'assetKey'=e.asset_key);
$fn$;

-- ---------------------------------------------------------------------------
-- 2. What stands between each imported course and release.
-- ---------------------------------------------------------------------------
-- The digest covers the plan, the course's structure and every file in it, so
-- a review is bound to exactly what the reviewer could see.
CREATE FUNCTION becomuna_auth.curriculum_plan_release_state(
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
      bool_and(e.activity_kind=a.item->>'kind') AS kind_matches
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
        WHEN l.asset_key IS NULL AND a.item->>'kind' IN ('reading','video')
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
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_release_state(uuid,uuid,uuid)
  FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Publication needs ready content and a review of that exact content.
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
  RETURN NEW;
END $fn$;

-- ---------------------------------------------------------------------------
-- 4. Review an imported course, read its release state and open its files.
-- ---------------------------------------------------------------------------
-- Common authority: organization catalog permission in an organization-wide
-- workspace, for an import of that organization.
CREATE FUNCTION becomuna_auth.require_curriculum_plan_publisher(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  publisher uuid;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  IF NOT EXISTS(SELECT 1 FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN publisher;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.require_curriculum_plan_publisher(uuid,text,uuid,uuid)
  FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.read_curriculum_plan_release(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS TABLE(course_version_id uuid,content_digest text,ready boolean,blockers jsonb,
  review_decision text,review_current boolean,reviewed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  publisher uuid;
BEGIN
  publisher:=becomuna_auth.require_curriculum_plan_publisher(
    p_session,p_digest,p_operation,p_import);
  RETURN QUERY
    SELECT s.course_version_id,s.content_digest,s.ready,s.blockers,d.decision,
      COALESCE(d.claim_key='curriculum-plan-review/v1:'||s.content_digest,false),d.decided_at
    FROM becomuna_auth.curriculum_plan_release_state(p_import,publisher) s
    LEFT JOIN LATERAL (
      SELECT r.decision,r.claim_key,r.decided_at FROM publication_review_decisions r
      WHERE r.course_version_id=s.course_version_id
      ORDER BY r.decided_at DESC,r.id DESC LIMIT 1
    ) d ON true;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_plan_release(uuid,text,uuid,uuid) FROM PUBLIC;

-- Any person with this authority may review, including the importer (product
-- owner, December 23). The caller names the content digest that was reviewed.
CREATE FUNCTION becomuna_auth.review_curriculum_plan_course(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid,
  p_course_version uuid,p_review uuid,p_decision text,p_content_digest text
) RETURNS TABLE(review_id uuid,course_version_id uuid,decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  publisher uuid;
  version_state text;
  release record;
  existing publication_review_decisions%ROWTYPE;
  claim text:='curriculum-plan-review/v1:'||p_content_digest;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  publisher:=becomuna_auth.require_curriculum_plan_publisher(
    p_session,p_digest,p_operation,p_import);
  IF p_review IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved','rejected')
    OR COALESCE(p_content_digest,'') !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'curriculum review is invalid' USING ERRCODE='check_violation';
  END IF;
  -- Same lock order as publication: the course version, then its import.
  SELECT v.state INTO version_state FROM course_versions v
    WHERE v.id=p_course_version AND EXISTS(SELECT 1 FROM curriculum_external_refs r
      WHERE r.import_id=p_import AND r.course_version_id=v.id)
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM curriculum_imports i WHERE i.id=p_import FOR SHARE;
  SELECT * INTO existing FROM publication_review_decisions r WHERE r.id=p_review;
  IF FOUND THEN
    IF existing.course_version_id IS DISTINCT FROM p_course_version
      OR existing.decision<>p_decision OR existing.claim_key<>claim
      OR existing.reviewer_id<>actor_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_review,p_course_version,p_decision;
    RETURN;
  END IF;
  IF version_state<>'draft' THEN
    RAISE EXCEPTION 'only a draft course can be reviewed' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO release FROM becomuna_auth.curriculum_plan_release_state(
    p_import,publisher,p_course_version);
  IF release.content_digest IS DISTINCT FROM p_content_digest THEN
    RAISE EXCEPTION 'reviewed content changed' USING ERRCODE='serialization_failure';
  END IF;
  IF p_decision='approved' AND release.ready IS NOT TRUE THEN
    RAISE EXCEPTION 'imported curriculum is not ready for release' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO publication_review_decisions(id,reviewer_id,decision,claim_key,decided_at,course_version_id)
    VALUES(p_review,actor_id,p_decision,claim,clock_timestamp(),p_course_version);
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.course_reviewed','course_version',p_course_version,now(),
      jsonb_build_object('actorId',actor_id,'planImportId',p_import,'reviewId',p_review,
        'decision',p_decision,'contentDigest',p_content_digest));
  RETURN QUERY SELECT p_review,p_course_version,p_decision;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.review_curriculum_plan_course(uuid,text,uuid,uuid,uuid,uuid,text,text)
  FROM PUBLIC;

-- A reviewer need not be the person who uploaded a file.
CREATE FUNCTION becomuna_auth.read_curriculum_plan_file(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid,p_asset_key text
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  publisher uuid;
BEGIN
  publisher:=becomuna_auth.require_curriculum_plan_publisher(
    p_session,p_digest,p_operation,p_import);
  RETURN QUERY
    SELECT f.* FROM curriculum_imports b
    CROSS JOIN LATERAL jsonb_array_elements(b.report->'batch'->'assets') x
    JOIN file_upload_intents f ON f.activated_asset_id=(x->>'assetId')::uuid
    WHERE b.owner_id=publisher AND b.format='curriculum-content-batch/v1'
      AND b.state='imported' AND b.report->>'planImportId'=p_import::text
      AND x->>'assetKey'=p_asset_key
      AND f.organization_id=publisher AND f.state='verified' AND f.sha256=x->>'digest'
      AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
      AND becomuna_auth.knowledge_source_rights_valid(publisher,
        (x->>'assetId')::uuid,x->>'digest',(x->>'rightsGrantId')::uuid);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.read_curriculum_plan_file(uuid,text,uuid,uuid,text) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 5. Publish a course that uses one file in more than one activity.
-- ---------------------------------------------------------------------------
-- The manifest lists each file once. Otherwise unchanged.
CREATE OR REPLACE FUNCTION becomuna_auth.publish_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course_version uuid, p_manifest uuid
) RETURNS TABLE (course_version_id uuid, state text, manifest_id uuid, review_decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  version_row course_versions%ROWTYPE;
  review_decision text;
  reviewer uuid;
  asset_count integer;
  manifest_digest text;
  existing_manifest content_manifests%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version FOR UPDATE;
  IF version_row.id IS NULL OR operator IS NULL OR NOT EXISTS (
    SELECT 1 FROM courses WHERE id = version_row.course_id AND publisher_id = operator
  ) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM activities activity
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    WHERE unit.course_version_id = version_row.id
  ) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT decision.decision, decision.reviewer_id INTO review_decision, reviewer
  FROM publication_review_decisions decision
  WHERE decision.course_version_id = version_row.id
  ORDER BY decision.decided_at DESC, decision.id DESC
  LIMIT 1;
  IF review_decision IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO asset_count
  FROM activity_assets link
  JOIN activities activity ON activity.id = link.activity_id
  JOIN lessons lesson ON lesson.id = activity.lesson_id
  JOIN course_units unit ON unit.id = lesson.unit_id
  WHERE unit.course_version_id = version_row.id;
  IF asset_count > 0 AND EXISTS (
    SELECT 1
    FROM activity_assets link
    JOIN activities activity ON activity.id = link.activity_id
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    JOIN assets asset ON asset.id = link.asset_id
    WHERE unit.course_version_id = version_row.id
      AND NOT EXISTS (
        SELECT 1 FROM asset_rights_grants grant_row
        WHERE grant_row.asset_id = asset.id AND grant_row.grantee_id = operator
          AND grant_row.purpose = 'instruction' AND grant_row.revoked_at IS NULL
          AND grant_row.valid_from <= now() AND (grant_row.valid_to IS NULL OR grant_row.valid_to > now())
      )
  ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  IF version_row.state = 'draft' THEN
    UPDATE course_versions SET state = 'published', published_at = now() WHERE id = version_row.id;
  ELSIF version_row.state <> 'published' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  IF asset_count = 0 THEN
    -- Native activities need the same publication and withdrawal anchor.
    -- This digest describes the empty asset list, not the activity content.
    manifest_digest := 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    SELECT * INTO existing_manifest FROM content_manifests
    WHERE course_version_id=version_row.id ORDER BY published_at DESC,id DESC LIMIT 1;
    IF FOUND THEN
      IF existing_manifest.digest IS DISTINCT FROM manifest_digest OR EXISTS (
        SELECT 1 FROM content_manifest_items WHERE manifest_id=existing_manifest.id
      ) THEN
        RAISE EXCEPTION 'content manifest conflict' USING ERRCODE='check_violation';
      END IF;
      RETURN QUERY SELECT version_row.id, 'published'::text, existing_manifest.id, 'approved'::text;
      RETURN;
    END IF;
    INSERT INTO content_manifests (id, course_version_id, digest, approved_by, published_at)
    VALUES (p_manifest, version_row.id, manifest_digest, reviewer, now());
  ELSE
    SELECT string_agg(asset.digest, ',' ORDER BY asset.digest) INTO manifest_digest
    FROM activity_assets link
    JOIN activities activity ON activity.id = link.activity_id
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    JOIN assets asset ON asset.id = link.asset_id
    WHERE unit.course_version_id = version_row.id;
    INSERT INTO content_manifests (id, course_version_id, digest, approved_by, published_at)
    VALUES (p_manifest, version_row.id, manifest_digest, reviewer, now())
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO content_manifest_items (id, manifest_id, asset_id, rights_grant_id, digest, usage_kind)
    SELECT gen_random_uuid(), p_manifest, asset.id, grant_row.id, asset.digest, 'instruction'
    FROM (
      SELECT DISTINCT placed.asset_id
      FROM activity_assets placed
      JOIN activities activity ON activity.id = placed.activity_id
      JOIN lessons lesson ON lesson.id = activity.lesson_id
      JOIN course_units unit ON unit.id = lesson.unit_id
      WHERE unit.course_version_id = version_row.id
    ) link
    JOIN assets asset ON asset.id = link.asset_id
    JOIN LATERAL (
      SELECT grant_row.id
      FROM asset_rights_grants grant_row
      WHERE grant_row.asset_id = asset.id AND grant_row.grantee_id = operator
        AND grant_row.purpose = 'instruction' AND grant_row.revoked_at IS NULL
        AND grant_row.valid_from <= now() AND (grant_row.valid_to IS NULL OR grant_row.valid_to > now())
      ORDER BY grant_row.valid_from, grant_row.id
      LIMIT 1
    ) grant_row ON true
    WHERE NOT EXISTS (
        SELECT 1 FROM content_manifest_items item
        WHERE item.manifest_id = p_manifest AND item.asset_id = asset.id AND item.usage_kind = 'instruction'
      );
  END IF;
  RETURN QUERY SELECT version_row.id, 'published'::text, p_manifest, 'approved'::text;
END $$;

-- ---------------------------------------------------------------------------
-- 6. An ordinary review cannot pass itself off as a review of an import.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.review_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course_version uuid, p_review uuid, p_decision text, p_claim text
) RETURNS TABLE (review_id uuid, course_version_id uuid, decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; version_row course_versions%ROWTYPE; existing publication_review_decisions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  IF version_row.id IS NULL OR p_decision NOT IN ('approved', 'rejected') OR btrim(p_claim) = ''
     OR p_claim LIKE 'curriculum-plan-review/%'
     OR NOT EXISTS (
       SELECT 1 FROM courses course_row
       JOIN operations operation_row ON operation_row.operator_id = course_row.publisher_id
       WHERE course_row.id = version_row.course_id AND operation_row.id = p_operation
     ) THEN
    RAISE EXCEPTION 'curriculum review is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM publication_review_decisions WHERE id = p_review;
  IF FOUND THEN
    IF existing.course_version_id IS DISTINCT FROM p_course_version OR existing.decision <> p_decision
       OR existing.claim_key <> p_claim OR existing.reviewer_id <> actor_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO publication_review_decisions (id, reviewer_id, decision, claim_key, decided_at, course_version_id)
    VALUES (p_review, actor_id, p_decision, p_claim, now(), p_course_version);
  END IF;
  RETURN QUERY SELECT p_review, p_course_version, p_decision;
END $$;

GRANT EXECUTE ON FUNCTION becomuna_auth.read_curriculum_plan_release(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.review_curriculum_plan_course(uuid,text,uuid,uuid,uuid,uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_curriculum_plan_file(uuid,text,uuid,uuid,text) TO becomuna_app;
