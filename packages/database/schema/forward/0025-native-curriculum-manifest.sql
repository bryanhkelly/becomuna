-- Native curriculum publication retains the existing manifest and rights boundary.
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
    FROM activity_assets link
    JOIN activities activity ON activity.id = link.activity_id
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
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
    WHERE unit.course_version_id = version_row.id
      AND NOT EXISTS (
        SELECT 1 FROM content_manifest_items item
        WHERE item.manifest_id = p_manifest AND item.asset_id = asset.id AND item.usage_kind = 'instruction'
      );
  END IF;
  RETURN QUERY SELECT version_row.id, 'published'::text, p_manifest, 'approved'::text;
END $$;
