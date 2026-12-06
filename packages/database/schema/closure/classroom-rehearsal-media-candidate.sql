-- Candidate only: coordinate migration allocation with the integration owner.
-- Derived from immutable 0047-classroom-playback; do not modify that migration.
-- Apply only to approved disposable databases until accepted.
-- Private eligibility helper shares publication, adoption, license, manifest,
-- file integrity, rights and withdrawal checks across live and rehearsal modes.
CREATE FUNCTION becomuna_auth.instruction_classroom_eligible_media(p_occurrence uuid,p_asset uuid)
RETURNS TABLE(asset_id uuid,upload_id uuid,activity_id uuid,title text,content_type text,
 byte_size integer,organization_id uuid,class_organization_id uuid,operation_id uuid,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $media$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (asset.id) asset.id,f.id,a.id,a.title,f.content_type,f.byte_size,f.organization_id,
    op.operator_id,op.id,f.sha256
  FROM class_sessions session_row
  JOIN classes c ON c.id=session_row.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.status='active'
  JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  JOIN session_activities sa ON sa.session_id=session_row.id AND sa.activity_id=a.id
  JOIN activity_assets aa ON aa.activity_id=a.id
  JOIN assets asset ON asset.id=aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id=asset.id
    AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
    AND f.content_type=asset.mime_type AND f.state='verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  JOIN LATERAL (
    SELECT m.id FROM content_manifests m WHERE m.course_version_id=cv.id
      AND m.published_at<=now() ORDER BY m.published_at DESC,m.id DESC LIMIT 1
  ) manifest ON true
  JOIN content_manifest_items item ON item.manifest_id=manifest.id
    AND item.asset_id=asset.id AND item.digest=asset.digest AND item.usage_kind='instruction'
  JOIN asset_rights_grants pinned ON pinned.id=item.rights_grant_id
    AND pinned.asset_id=asset.id AND pinned.purpose=item.usage_kind
    AND pinned.revoked_at IS NULL AND pinned.valid_from<=now()
    AND (pinned.valid_to IS NULL OR pinned.valid_to>now())
  WHERE session_row.id=p_occurrence
    AND c.state='active' AND d.state='active'
    AND (p_asset IS NULL OR asset.id=p_asset)
    AND f.content_type IN ('video/mp4','video/webm')
    AND (SELECT review.decision FROM publication_review_decisions review
      WHERE review.course_version_id=cv.id
      ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
    AND EXISTS (
      SELECT 1 FROM asset_rights_grants applicable
      WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
        AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
        AND applicable.valid_from<=now()
        AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
    )
    AND (ca.license_id IS NULL OR EXISTS (
      SELECT 1 FROM content_licenses license
      WHERE license.id=ca.license_id AND license.course_version_id=cv.id
        AND license.licensee_id=op.operator_id AND license.status='active'
        AND license.valid_from<=now()
        AND (license.valid_to IS NULL OR license.valid_to>now())
    ))
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests wm ON wm.id=w.manifest_id
      WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
        AND (w.item_id IS NULL OR EXISTS (
          SELECT 1 FROM content_manifest_items wi
          WHERE wi.id=w.item_id AND wi.asset_id=asset.id
        ))
    ) ORDER BY asset.id,sa.position,a.id,f.id;
END $media$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_eligible_media(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_media(p_run uuid,p_asset uuid)
RETURNS TABLE(asset_id uuid,upload_id uuid,activity_id uuid,title text,content_type text,
 byte_size integer,organization_id uuid,class_organization_id uuid,operation_id uuid,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $media$
DECLARE v_actor uuid:=becomuna_auth.actor(); v_scope record; v_asset uuid;
BEGIN
  IF v_actor IS NULL THEN RETURN; END IF;
  SELECT s.id AS occurrence_id,c.id AS class_id,d.id AS deployment_id,d.operation_id
    INTO v_scope
  FROM session_delivery_runs r
  JOIN class_sessions s ON s.id=r.session_id
  JOIN classes c ON c.id=s.class_id
  JOIN deployments d ON d.id=c.deployment_id
  WHERE r.id=p_run AND r.state='running' AND s.state='in_progress';
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM becomuna_auth.require_workspace_operation(v_scope.operation_id);
  IF becomuna_auth.has_role_permission(v_scope.operation_id,v_scope.deployment_id,v_scope.class_id,'manage_delivery')
     AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=v_scope.occurrence_id
        AND ss.person_id=v_actor AND ss.role IN ('teacher','instructor','facilitator'))
  THEN
    RETURN QUERY SELECT m.* FROM becomuna_auth.instruction_classroom_eligible_media(v_scope.occurrence_id,p_asset) m
      ORDER BY m.asset_id;
    RETURN;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM session_participants sp
         JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
         JOIN enrollments e ON e.id=ce.enrollment_id
         JOIN session_device_connections dc ON dc.participant_id=sp.id AND dc.run_id=p_run AND dc.disconnected_at IS NULL
         WHERE sp.session_id=v_scope.occurrence_id AND ce.person_id=v_actor AND ce.state='active'
          AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
          AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
  THEN RETURN; END IF;
  SELECT ev.asset_id INTO v_asset FROM session_control_events ev WHERE ev.run_id=p_run
    AND ev.command IN ('play','pause','seek') ORDER BY ev.sequence DESC LIMIT 1;
  IF v_asset IS NULL OR (p_asset IS NOT NULL AND p_asset<>v_asset) THEN RETURN; END IF;
  RETURN QUERY SELECT m.* FROM becomuna_auth.instruction_classroom_eligible_media(v_scope.occurrence_id,v_asset) m;
END $media$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_media(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_media(uuid,uuid) TO becomuna_app;

-- Separate permission from media availability: a valid session can have no video.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_rehearsal_allowed(p_occurrence uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $media$
DECLARE v_scope record;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN RETURN false; END IF;
  SELECT s.id AS occurrence_id,d.operation_id,d.id AS deployment_id,c.id AS class_id
    INTO v_scope
  FROM class_sessions s
  JOIN calendar_events ev ON ev.id=s.event_id
  JOIN classes c ON c.id=s.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id
  WHERE s.id=p_occurrence AND s.state='scheduled' AND ev.state='scheduled'
    AND c.state='active' AND d.state='active' AND op.status='active'
    AND ev.ends_at>now()
    AND (c.ends_at IS NULL OR c.ends_at>now())
    AND (d.ends_at IS NULL OR d.ends_at>now())
    AND NOT EXISTS(SELECT 1 FROM session_delivery_runs r WHERE r.session_id=s.id);
  IF NOT FOUND THEN RETURN false; END IF;
  -- Resolve the requested occurrence before evaluating the workspace guard;
  -- never evaluate a guard on an unrelated row from a reordered join.
  PERFORM becomuna_auth.require_workspace_operation(v_scope.operation_id);
  RETURN becomuna_auth.has_role_permission(
      v_scope.operation_id,v_scope.deployment_id,v_scope.class_id,'manage_delivery')
    AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=v_scope.occurrence_id
      AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator'));
END $media$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_rehearsal_allowed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_rehearsal_allowed(uuid) TO becomuna_app;

-- Read-only rehearsal. It does not call open_instructional_session and
-- requires neither a learner enrollment nor a live run.
CREATE FUNCTION becomuna_auth.instruction_classroom_rehearsal_media(p_occurrence uuid,p_asset uuid)
RETURNS TABLE(asset_id uuid,upload_id uuid,activity_id uuid,title text,content_type text,
 byte_size integer,organization_id uuid,class_organization_id uuid,operation_id uuid,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $media$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT m.* FROM becomuna_auth.instruction_classroom_eligible_media(p_occurrence,p_asset) m
  WHERE becomuna_auth.instruction_classroom_rehearsal_allowed(p_occurrence)
  ORDER BY m.asset_id;
END $media$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_rehearsal_media(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_rehearsal_media(uuid,uuid) TO becomuna_app;
