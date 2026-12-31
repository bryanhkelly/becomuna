-- The records related to a record, and what happened to it.
--
-- 1. Both reads start from one question: may this person open the record? The
--    answer repeats the rule of the record's own page and is never an error,
--    so a record that is not theirs is simply not found.
-- 2. A related record is listed only when the person may open that one too.
-- 3. History comes from rows that are already stored: the record's own dates,
--    its decisions and the audit trail. Nothing new is written, and there is
--    no second log. Reasons, notes, messages and the values before and after a
--    change are never returned. Health, safeguarding, support and custody are
--    not read at all.
-- 4. An applicant sees the steps of their own application without the names of
--    staff, internal notes or earlier decisions.

-- 'staff' when the person may open the record's page at work, 'own' for the
-- applicant or their guardian, and null when they may not open it.
CREATE FUNCTION becomuna_auth.record_audience(p_organization uuid, p_kind text, p_record uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH selected AS (
    SELECT nullif(current_setting('becomuna.workspace_organization_id', true), '') AS organization,
      coalesce(current_setting('becomuna.workspace_organization_wide', true), 'false') = 'true' AS wide
  ), workplace AS (
    SELECT coalesce(s.organization = p_organization::text, true) AS here,
      coalesce(s.organization = p_organization::text AND s.wide, s.organization IS NULL) AS whole,
      EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization AND o.status = 'active') AS active
    FROM selected s
  )
  SELECT CASE p_kind
    WHEN 'program' THEN (SELECT 'staff' FROM programs p
      WHERE p.id = p_record AND p.publisher_id = p_organization AND w.whole AND w.active
        AND (becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
          OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog')
          OR becomuna_auth.actor_has_organization_permission(p_organization, 'read_catalog')))
    WHEN 'curriculum' THEN (SELECT 'staff' FROM courses c
      WHERE c.id = p_record AND c.publisher_id = p_organization AND w.whole AND w.active
        AND (becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
          OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog')
          OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance')
          OR becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')))
    WHEN 'deployment' THEN (SELECT 'staff' FROM deployments d JOIN operations o ON o.id = d.operation_id
      WHERE d.id = p_record AND o.operator_id = p_organization
        AND becomuna_auth.in_selected_workspace(o.id)
        AND (becomuna_auth.has_role_permission(o.id, d.id, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_catalog')
          OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_enrollment')))
    WHEN 'class' THEN (SELECT 'staff' FROM classes c JOIN deployments d ON d.id = c.deployment_id
        JOIN operations o ON o.id = d.operation_id
      WHERE c.id = p_record AND o.operator_id = p_organization
        AND becomuna_auth.in_selected_workspace(o.id)
        AND (becomuna_auth.has_role_permission(o.id, d.id, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_catalog')
          OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_enrollment')
          OR EXISTS (SELECT 1 FROM class_staff_assignments a
            WHERE a.class_id = c.id AND a.person_id = becomuna_auth.actor()
              AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now()))))
    WHEN 'site' THEN (SELECT 'staff' FROM sites s
        JOIN entity_refs ref ON ref.site_id = s.id AND ref.kind = 'site'
      WHERE s.id = p_record AND s.owner_id = p_organization AND w.here
        AND becomuna_auth.actor_covers(ref.id, 'manage_organization') LIMIT 1)
    WHEN 'organization' THEN (SELECT 'staff' WHERE p_record = p_organization AND w.here
        AND becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization'))
    WHEN 'person' THEN (SELECT 'staff' WHERE w.here
        AND becomuna_auth.actor_has_any_directory(p_organization)
        AND (becomuna_auth.actor_reads_learner(p_organization, p_record)
          OR EXISTS (SELECT 1 FROM role_assignments ra
            WHERE ra.person_id = p_record
              AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
              AND becomuna_auth.actor_reads_scope(ra.scope_id))))
    WHEN 'application' THEN coalesce(
      (SELECT 'staff' FROM applications a JOIN deployments d ON d.id = a.deployment_id
          JOIN operations o ON o.id = d.operation_id
          JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = o.id
        WHERE a.id = p_record AND o.operator_id = p_organization AND o.status = 'active'
          AND becomuna_auth.in_selected_workspace(o.id)
          AND becomuna_auth.actor_covers(scope.id, 'write_enrollment') LIMIT 1),
      (SELECT 'own' FROM applications a
        WHERE a.id = p_record AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id)))
  END
  FROM workplace w
$$;

-- Up to five of each kind, with how many there are. Only for people at work:
-- a learner's and a guardian's pages already lead to their own records.
CREATE FUNCTION becomuna_auth.related_records(
  p_session uuid, p_digest text, p_organization uuid, p_kind text, p_record uuid
) RETURNS TABLE (kind text, id uuid, title text, total integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF becomuna_auth.record_audience(p_organization, p_kind, p_record) IS DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'no_data_found';
  END IF;
  RETURN QUERY
  WITH placed AS MATERIALIZED (
    -- The site programs this record belongs to, or that belong to it.
    SELECT d.id FROM deployments d JOIN operations o ON o.id = d.operation_id AND o.operator_id = p_organization
    WHERE CASE p_kind
      WHEN 'deployment' THEN d.id = p_record
      WHEN 'class' THEN d.id = (SELECT c.deployment_id FROM classes c WHERE c.id = p_record)
      WHEN 'application' THEN d.id = (SELECT a.deployment_id FROM applications a WHERE a.id = p_record)
      WHEN 'program' THEN d.offering_version_id IN (SELECT v.id FROM offerings f
        JOIN offering_versions v ON v.offering_id = f.id WHERE f.program_id = p_record)
      WHEN 'site' THEN d.id IN (SELECT s.deployment_id FROM deployment_sites s WHERE s.site_id = p_record)
      WHEN 'curriculum' THEN d.id IN (SELECT c.deployment_id FROM course_versions v
        JOIN course_adoptions a ON a.course_version_id = v.id
        JOIN class_curriculum_adoptions u ON u.adoption_id = a.id
          AND u.valid_from <= now() AND (u.valid_to IS NULL OR u.valid_to > now())
        JOIN classes c ON c.id = u.class_id WHERE v.course_id = p_record)
      ELSE false END
  ), taught AS MATERIALIZED (
    -- Its classes: itself, or those of the site programs that have not ended.
    SELECT c.id, c.title, c.starts_at FROM classes c
    WHERE CASE WHEN p_kind = 'class' THEN c.id = p_record
      WHEN p_kind IN ('deployment', 'program', 'site') THEN
        c.state IN ('planned', 'active') AND c.deployment_id IN (SELECT p.id FROM placed p)
      ELSE false END
  ), candidates AS (
    SELECT DISTINCT 'program' AS kind, p.id, p.title
    FROM placed JOIN deployments d ON d.id = placed.id
    JOIN offering_versions v ON v.id = d.offering_version_id
    JOIN offerings f ON f.id = v.offering_id JOIN programs p ON p.id = f.program_id
    WHERE NOT becomuna_auth.sold_alone(v.id)
    UNION
    SELECT 'deployment', d.id, d.name FROM placed JOIN deployments d ON d.id = placed.id
    UNION
    SELECT 'site', s.id, s.name FROM placed
    JOIN deployment_sites l ON l.deployment_id = placed.id JOIN sites s ON s.id = l.site_id
    UNION
    SELECT 'class', t.id, t.title FROM taught t WHERE p_kind = 'site'
    UNION
    SELECT 'curriculum', co.id, co.title FROM taught t
    JOIN class_curriculum_adoptions u ON u.class_id = t.id
      AND u.valid_from <= now() AND (u.valid_to IS NULL OR u.valid_to > now())
    JOIN course_adoptions a ON a.id = u.adoption_id
    JOIN course_versions v ON v.id = a.course_version_id JOIN courses co ON co.id = v.course_id
    UNION
    SELECT 'person', p.id, coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name
    FROM taught t JOIN class_staff_assignments s ON s.class_id = t.id
      AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
    JOIN persons p ON p.id = s.person_id
    WHERE p_kind <> 'site'
    UNION
    SELECT 'person', p.id, coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name
    FROM applications a JOIN persons p ON p.id = a.person_id
    WHERE p_kind = 'application' AND a.id = p_record
  ), openable AS (
    SELECT c.kind, c.id, c.title FROM candidates c
    WHERE NOT (c.kind = p_kind AND c.id = p_record)
      AND becomuna_auth.record_audience(p_organization, c.kind, c.id) = 'staff'
  ), ranked AS (
    SELECT o.*, count(*) OVER (PARTITION BY o.kind)::integer AS total,
      row_number() OVER (PARTITION BY o.kind ORDER BY lower(o.title), o.id) AS place
    FROM openable o
  )
  SELECT r.kind, r.id, r.title, r.total FROM ranked r WHERE r.place <= 5
  ORDER BY r.kind, r.place;
END $$;

-- A program's settings are saved as commands, so its history is found by the
-- version each command named; a class's by the class.
CREATE INDEX IF NOT EXISTS ix_audit_events_program_version
  ON public.audit_events ((details->'request'->>'programVersionId'))
  WHERE object_type = 'program_command' AND details->'request'->>'programVersionId' IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_audit_events_class_command
  ON public.audit_events ((details->'request'->>'classId'))
  WHERE action IN ('set_registration', 'set_class_age_policy');

-- What happened, who did it and when, newest first and at most 100.
CREATE FUNCTION becomuna_auth.record_history(
  p_session uuid, p_digest text, p_organization uuid, p_kind text, p_record uuid
) RETURNS TABLE (event_key text, happened_at timestamptz, event text, subject text, actor_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_audience text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  v_audience := becomuna_auth.record_audience(p_organization, p_kind, p_record);
  IF v_audience IS NULL OR p_kind = 'person' THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'no_data_found';
  END IF;
  RETURN QUERY
  WITH steps(source, happened, code, about, person_id) AS (
    -- An application.
    SELECT a.id, a.submitted_at, 'application.submitted', NULL::text, NULL::uuid
    FROM applications a WHERE p_kind = 'application' AND a.id = p_record
    UNION ALL
    SELECT i.id, i.created_at, CASE i.item_kind WHEN 'information_request'
      THEN 'application.information_requested' ELSE 'application.note_recorded' END, NULL, i.created_by
    FROM admission_application_review_items i
    WHERE p_kind = 'application' AND i.application_id = p_record
      AND (v_audience = 'staff' OR (i.audience = 'applicant' AND i.item_kind = 'information_request'))
    UNION ALL
    SELECT i.id, i.satisfied_at, 'application.information_received', NULL, NULL
    FROM admission_application_review_items i
    WHERE p_kind = 'application' AND i.application_id = p_record AND i.item_kind = 'information_request'
      AND (v_audience = 'staff' OR i.audience = 'applicant')
    UNION ALL
    SELECT d.id, d.decided_at, 'application.decided', d.decision, d.actor_id
    FROM admission_decisions d
    WHERE p_kind = 'application' AND d.application_id = p_record
      AND (v_audience = 'staff' OR NOT EXISTS (SELECT 1 FROM admission_decisions later
        WHERE later.application_id = d.application_id AND (later.decided_at, later.id) > (d.decided_at, d.id)))
    UNION ALL
    SELECT e.id, e.occurred_at, replace(e.action, 'application_reference.', 'application.reference_'), NULL, e.actor_id
    FROM audit_events e
    WHERE p_kind = 'application' AND v_audience = 'staff' AND e.object_id = p_record
      AND e.action IN ('application_reference.requested', 'application_reference.reminded', 'application_reference.withdrawn')

    -- A program.
    UNION ALL
    SELECT p.id, p.created_at, 'program.created', NULL, NULL
    FROM programs p WHERE p_kind = 'program' AND p.id = p_record
    UNION ALL
    SELECT v.id, v.published_at, 'program.published', v.revision::text,
      (SELECT e.actor_id FROM audit_events e WHERE e.object_type = 'program_command'
        AND e.action = 'publish_configured_program'
        AND e.details->'request'->>'programVersionId' = v.id::text ORDER BY e.occurred_at DESC LIMIT 1)
    FROM program_versions v WHERE p_kind = 'program' AND v.program_id = p_record
    UNION ALL
    SELECT f.id, f.created_at, 'program.offering_added', f.title, NULL
    FROM offerings f WHERE p_kind = 'program' AND f.program_id = p_record
    UNION ALL
    SELECT d.id, d.created_at, 'program.placed', d.name, NULL
    FROM offerings f JOIN offering_versions v ON v.offering_id = f.id
    JOIN deployments d ON d.offering_version_id = v.id
    JOIN operations o ON o.id = d.operation_id AND o.operator_id = p_organization
    WHERE p_kind = 'program' AND f.program_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, CASE e.action
        WHEN 'set_program_page_live' THEN CASE WHEN e.details->'request'->>'live' = 'true'
          THEN 'program.page_shown' ELSE 'program.page_hidden' END
        WHEN 'confirm_program_review' THEN 'program.review_confirmed'
        ELSE 'program.changed' END,
      CASE WHEN e.action IN ('set_program_page_live', 'confirm_program_review') THEN NULL
        ELSE replace(e.action, 'set_program_', '') END, e.actor_id
    FROM program_versions v JOIN audit_events e ON e.object_type = 'program_command'
      AND e.details->'request'->>'programVersionId' = v.id::text
    WHERE p_kind = 'program' AND v.program_id = p_record
      AND e.action IN ('set_program_audience', 'set_program_outcomes', 'set_program_rules', 'set_program_admission',
        'set_program_pricing', 'set_program_page', 'set_program_calendar', 'set_program_registration',
        'set_program_page_live', 'confirm_program_review')

    -- A site program.
    UNION ALL
    SELECT d.id, d.created_at, 'deployment.created', NULL, NULL
    FROM deployments d WHERE p_kind = 'deployment' AND d.id = p_record
    UNION ALL
    SELECT c.id, c.created_at, 'deployment.class_added', c.title, NULL
    FROM classes c WHERE p_kind = 'deployment' AND c.deployment_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, 'deployment.application_changed', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'deployment' AND e.object_id = p_record
      AND e.action = 'admission_requirements.set'

    -- A class.
    UNION ALL
    SELECT c.id, c.created_at, 'class.created', NULL, NULL
    FROM classes c WHERE p_kind = 'class' AND c.id = p_record
    UNION ALL
    SELECT u.id, u.valid_from, 'class.curriculum_chosen', v.title, NULL
    FROM class_curriculum_adoptions u JOIN course_adoptions a ON a.id = u.adoption_id
    JOIN course_versions v ON v.id = a.course_version_id
    WHERE p_kind = 'class' AND u.class_id = p_record
    UNION ALL
    SELECT s.id, s.valid_from, 'class.staff_added', p.given_name || ' ' || p.family_name, NULL
    FROM class_staff_assignments s JOIN persons p ON p.id = s.person_id
    WHERE p_kind = 'class' AND s.class_id = p_record
    UNION ALL
    SELECT s.id, s.valid_to, 'class.staff_ended', p.given_name || ' ' || p.family_name, NULL
    FROM class_staff_assignments s JOIN persons p ON p.id = s.person_id
    WHERE p_kind = 'class' AND s.class_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, CASE WHEN e.action = 'set_class_age_policy' THEN 'class.age_policy_changed'
        WHEN e.details->'request'->>'open' = 'true' THEN 'class.registration_opened'
        ELSE 'class.registration_closed' END, NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'class' AND e.details->'request'->>'classId' = p_record::text
      AND e.action IN ('set_registration', 'set_class_age_policy')
    UNION ALL
    SELECT e.id, e.occurred_at, 'class.credits_set', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'class' AND e.object_id = p_record AND e.action = 'class_credits.set'

    -- A curriculum.
    UNION ALL
    SELECT v.id, v.created_at, 'curriculum.version_created', v.revision::text, NULL
    FROM course_versions v WHERE p_kind = 'curriculum' AND v.course_id = p_record
    UNION ALL
    SELECT d.id, d.decided_at, CASE d.decision WHEN 'approved' THEN 'curriculum.approved'
      WHEN 'withdrawn' THEN 'curriculum.approval_withdrawn' ELSE 'curriculum.declined' END, v.revision::text, d.reviewer_id
    FROM course_versions v JOIN publication_review_decisions d ON d.course_version_id = v.id
    WHERE p_kind = 'curriculum' AND v.course_id = p_record
    UNION ALL
    SELECT v.id, v.published_at, 'curriculum.published', v.revision::text, NULL
    FROM course_versions v WHERE p_kind = 'curriculum' AND v.course_id = p_record
    UNION ALL
    SELECT x.id, x.effective_at, 'curriculum.withdrawn', v.revision::text, x.actor_id
    FROM course_versions v JOIN content_manifests m ON m.course_version_id = v.id
    JOIN content_withdrawals x ON x.manifest_id = m.id AND x.item_id IS NULL
    WHERE p_kind = 'curriculum' AND v.course_id = p_record

    -- A site: its status, its launch approval, its website and its documents.
    UNION ALL
    SELECT r.id, r.created_at, 'site.created', NULL, (SELECT l.actor_context_id
      FROM institution_lifecycle_events l WHERE l.site_id = r.id AND l.event_kind = 'created' LIMIT 1)
    FROM sites r WHERE p_kind = 'site' AND r.id = p_record
    UNION ALL
    SELECT l.id, l.recorded_at, 'site.status_changed', l.status, l.actor_context_id
    FROM institution_lifecycle_events l
    WHERE p_kind = 'site' AND l.site_id = p_record AND l.event_kind = 'transition'
    UNION ALL
    SELECT e.id, e.occurred_at, replace(e.action, 'site_launch.', 'site.launch_'), NULL, e.actor_id
    FROM entity_refs ref JOIN qualification_applications a ON a.subject_id = ref.id
    LEFT JOIN qualification_decisions d ON d.application_id = a.id
    JOIN audit_events e ON e.object_id IN (a.id, d.id)
    WHERE p_kind = 'site' AND ref.kind = 'site' AND ref.site_id = p_record
      AND e.action IN ('site_launch.requested', 'site_launch.approved', 'site_launch.declined', 'site_launch.withdrawn')
    UNION ALL
    SELECT w.id, step.happened, step.code, NULL, step.person_id
    FROM entity_refs ref JOIN website_bindings b ON b.entity_id = ref.id
    JOIN website_publications w ON w.website_id = b.website_id
    CROSS JOIN LATERAL (VALUES (w.published_at, 'site.website_published', w.published_by),
      (w.withdrawn_at, 'site.website_taken_down', NULL::uuid)) step(happened, code, person_id)
    WHERE p_kind = 'site' AND ref.kind = 'site' AND ref.site_id = p_record
      -- Publishing a new version replaces the one before it; only an address
      -- taken down is worth saying.
      AND NOT (step.code = 'site.website_taken_down' AND EXISTS (SELECT 1 FROM website_publications n
        WHERE n.website_id = w.website_id AND n.id <> w.id AND n.published_at >= w.published_at))
    UNION ALL
    SELECT e.id, e.occurred_at, 'site.details_changed', NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'site' AND e.object_id = p_record
      AND e.action IN ('site.profile.updated', 'site.setup_details.updated')
    UNION ALL
    SELECT e.id, e.occurred_at, replace(e.action, 'site.compliance_document.', 'site.document_'), c.title, e.actor_id
    FROM site_compliance_documents c JOIN audit_events e ON e.object_id = c.id
    WHERE p_kind = 'site' AND c.site_id = p_record
      AND e.action IN ('site.compliance_document.recorded', 'site.compliance_document.updated', 'site.compliance_document.archived')

    -- An organization.
    UNION ALL
    SELECT r.id, r.created_at, 'organization.created', NULL, (SELECT l.actor_context_id
      FROM institution_lifecycle_events l WHERE l.organization_id = r.id AND l.event_kind = 'created' LIMIT 1)
    FROM organizations r WHERE p_kind = 'organization' AND r.id = p_record
    UNION ALL
    SELECT l.id, l.recorded_at, 'organization.status_changed', l.status, l.actor_context_id
    FROM institution_lifecycle_events l
    WHERE p_kind = 'organization' AND l.organization_id = p_record AND l.event_kind = 'transition'
    UNION ALL
    SELECT s.id, s.created_at, 'organization.site_added', s.name, NULL
    FROM sites s WHERE p_kind = 'organization' AND s.owner_id = p_record
    UNION ALL
    SELECT e.id, e.occurred_at, CASE WHEN e.action LIKE 'organization.logo%' THEN 'organization.logo_changed'
      WHEN e.action = 'organization.structure.changed' THEN 'organization.structure_changed'
      ELSE 'organization.sign_in_rules_changed' END, NULL, e.actor_id
    FROM audit_events e WHERE p_kind = 'organization' AND e.object_id = p_record
      AND e.action IN ('organization.logo_set', 'organization.logo_removed', 'organization.structure.changed',
        'organization.session_policy.changed')
    UNION ALL
    SELECT e.id, e.occurred_at, 'organization.settings_changed', NULL, NULL
    FROM domain_events e WHERE p_kind = 'organization' AND e.aggregate_type = 'organization'
      AND e.aggregate_id = p_record AND e.event_kind = 'organization_settings_updated'
  ), told AS (
    -- An open-ended or not yet reached date is not something that happened.
    SELECT DISTINCT s.code || ':' || s.source::text AS event_key, s.happened, s.code, s.about, s.person_id
    FROM steps s WHERE s.happened <= clock_timestamp()
  )
  SELECT t.event_key, t.happened, t.code, t.about,
    CASE WHEN v_audience = 'staff' THEN (SELECT coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name
      FROM persons p WHERE p.id = t.person_id) END
  FROM told t ORDER BY t.happened DESC, t.event_key LIMIT 100;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_audience(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.related_records(uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.related_records(uuid,text,uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_history(uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_history(uuid,text,uuid,text,uuid) TO becomuna_app;
