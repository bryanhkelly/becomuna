-- Canonical enrollment and classroom readback: personal and guardian
-- admission application readback, the restricted registrar admission
-- queue and Classroom Connect rehearsal media eligibility.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/admission-application-readback.sql
-- Admission recovery candidate. Allocate through the serial migration owner.
-- Personal and current enrollment-authorized guardian readback only.
-- No reason/internal review notes, unrelated applicants, or inferred acceptance.
CREATE FUNCTION becomuna_auth.admission_application_readback(
  p_deployment uuid, p_person uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  application_id uuid, deployment_id uuid, person_id uuid,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz,
  offer_id uuid, offer_state text, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.deployment_id, a.person_id, a.state, a.submitted_at,
         decision.decision, decision.decided_at,
         offer.id, offer.state, offer.expires_at
  FROM public.applications a
  LEFT JOIN LATERAL (
    SELECT d.id, d.decision, d.decided_at
    FROM public.admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC
    LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM public.admission_offers o
    WHERE o.decision_id = decision.id
      AND decision.decision = 'admit'
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 1
  ) offer ON true
  WHERE a.deployment_id = p_deployment
    AND a.person_id = p_person
    AND (p_after IS NULL OR a.id > p_after)
    AND becomuna_auth.actor() IS NOT NULL
    AND (
      p_person = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM public.guardian_authorities g
        WHERE g.guardian_id = becomuna_auth.actor()
          AND g.dependent_id = p_person
          AND g.revoked_at IS NULL
          AND g.valid_from <= now()
          AND (g.valid_to IS NULL OR g.valid_to > now())
          AND g.scope @> '{"enrollment":true}'::jsonb
      )
    )
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_application_readback(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_application_readback(uuid,uuid,integer,uuid) TO becomuna_app;

-- Source: candidates/registrar-admission-queue.sql
-- Restricted registrar admission queue candidate; allocate through WS-00.
-- A deployment-level application is not a site-level or Class-level record.
-- Only operation-covering write_enrollment authority may enumerate applicants.
CREATE FUNCTION becomuna_auth.registrar_admission_queue(
  p_operation uuid, p_deployment uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  application_id uuid, deployment_id uuid, deployment_name text,
  person_id uuid, given_name text, family_name text,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz, decision_reason text,
  offer_id uuid, offer_state text, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, dep.id, dep.name, a.person_id, person.given_name,
         person.family_name, a.state, a.submitted_at,
         decision.decision, decision.decided_at, decision.reason,
         offer.id, offer.state, offer.expires_at
  FROM public.applications a
  JOIN public.deployments dep ON dep.id = a.deployment_id
  JOIN public.operations op ON op.id = dep.operation_id
  JOIN public.persons person ON person.id = a.person_id
  JOIN public.entity_refs scope ON scope.kind = 'operation'
    AND scope.operation_id = op.id
  LEFT JOIN LATERAL (
    SELECT d.id, d.decision, d.decided_at, d.reason
    FROM public.admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM public.admission_offers o
    WHERE o.decision_id = decision.id AND decision.decision = 'admit'
    ORDER BY o.created_at DESC, o.id DESC LIMIT 1
  ) offer ON true
  WHERE op.id = p_operation AND op.status = 'active'
    AND (p_deployment IS NULL OR dep.id = p_deployment)
    AND (p_after IS NULL OR a.id > p_after)
    AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.actor_covers(scope.id, 'write_enrollment')
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.registrar_admission_queue(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.registrar_admission_queue(uuid,uuid,integer,uuid) TO becomuna_app;

-- Source: closure/classroom-rehearsal-media-candidate.sql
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
