-- 0301-record-documents: find a document from its record, and more of the
-- files a person may open.
--
-- 1. file_upload_names keeps the name a file was sent with. Uploads made
--    before this have none and are still named after their record.
-- 2. Class staff open the files of their class: what is attached to its
--    assignments, whoever added it, and the released files of its curriculum.
-- 3. A document staff uploaded opens for the person who uploaded it, and for
--    whoever may open the launch it is a source of. Nobody else gains it.
--    One that is evidence about a person (health, safeguarding, support,
--    learner data sharing) is in no list and does not open from here.
-- 4. find_documents is my_documents (0276) with these files, and can be asked
--    for one person's or one class's. It only narrows: whatever it finds for a
--    record is in the reader's own list too. my_documents stays for the API
--    released before this.
-- Adds one table and functions. No stored row or existing function's access
-- changes; staff_submission_review also names each attachment.

CREATE TABLE public.file_upload_names (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  file_name text NOT NULL,
  CONSTRAINT file_upload_names_file_name_check CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 255 AND file_name !~ '[[:cntrl:]]')
);
COMMENT ON TABLE public.file_upload_names IS 'The name a file was sent with, for people who may open the file';
ALTER TABLE public.file_upload_names ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.file_upload_names FROM PUBLIC, becomuna_app;

-- The person sending a file names it as they start. The first name stays.
CREATE FUNCTION becomuna_auth.name_file_upload(p_session uuid, p_digest text, p_upload uuid, p_name text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM file_upload_intents f WHERE f.id = p_upload AND f.actor_id = v_actor) THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO file_upload_names(upload_id, file_name) VALUES (p_upload, btrim(p_name))
  ON CONFLICT (upload_id) DO NOTHING;
END $$;

-- The names of assignment files the caller may see: as class staff, as a
-- learner the assignment was given to, or because they handed the file in.
CREATE FUNCTION becomuna_auth.assignment_file_names(p_session uuid, p_digest text, p_class uuid, p_assignments uuid[])
RETURNS TABLE(asset_id uuid, file_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH seen AS (
    SELECT f.asset_id FROM becomuna_auth.staff_assignment_files(p_class, p_assignments) f
    UNION
    SELECT f.asset_id FROM unnest(p_assignments[1:100]) a(id)
    CROSS JOIN LATERAL becomuna_auth.read_learner_assignment_files(p_session, p_digest, p_class, a.id) f
    UNION
    SELECT f.asset_id FROM unnest(p_assignments[1:100]) a(id)
    CROSS JOIN LATERAL becomuna_auth.my_submitted_files(a.id) f
  )
  SELECT s.asset_id, n.file_name FROM seen s JOIN file_upload_names n ON n.upload_id = s.asset_id
$$;

-- ---------------------------------------------------------------------------
-- Files of a class, for its staff
-- ---------------------------------------------------------------------------

-- A file on the current version of an assignment, drafts included, for the
-- staff who write that class's assignments.
CREATE FUNCTION becomuna_auth.read_staff_assignment_file(
  p_session uuid, p_digest text, p_class uuid, p_assignment uuid, p_asset uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_learning_staff(p_session, p_digest, p_class);
  RETURN QUERY SELECT f.* FROM becomuna_auth.staff_assignment_files(p_class, ARRAY[p_assignment]) x
    JOIN file_upload_intents f ON f.id = x.asset_id AND f.activated_asset_id = f.id AND f.state = 'verified'
    WHERE x.asset_id = p_asset;
END $$;

-- The released files of the curriculum a class follows. The conditions are
-- those read_learner_curriculum_file puts on the file itself.
CREATE FUNCTION becomuna_auth.released_class_files(p_class uuid)
RETURNS TABLE(activity_id uuid, activity_title text, place integer[], asset_id uuid, content_type text, byte_size integer,
  organization_id uuid, class_organization_id uuid, operation_id uuid, sha256 text, added_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH followed AS MATERIALIZED (
    SELECT cv.id AS course_version_id, op.id AS operation_id, op.operator_id, ca.license_id, manifest.id AS manifest_id
    FROM classes c
    JOIN deployments d ON d.id = c.deployment_id
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN class_curriculum_adoptions cca ON cca.class_id = c.id
      AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
    JOIN course_adoptions ca ON ca.id = cca.adoption_id AND ca.operation_id = op.id
      AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
    JOIN course_versions cv ON cv.id = ca.course_version_id AND cv.state = 'published'
    JOIN LATERAL (SELECT m.id FROM content_manifests m WHERE m.course_version_id = cv.id AND m.published_at <= now()
      ORDER BY m.published_at DESC, m.id DESC LIMIT 1) manifest ON true
    WHERE c.id = p_class AND becomuna_auth.curriculum_adoption_accessible(ca.id, op.id)
      AND (SELECT r.decision FROM publication_review_decisions r WHERE r.course_version_id = cv.id
        ORDER BY r.decided_at DESC, r.id DESC LIMIT 1) = 'approved'
      AND (ca.license_id IS NULL OR EXISTS (SELECT 1 FROM content_licenses l
        WHERE l.id = ca.license_id AND l.course_version_id = cv.id AND l.licensee_id = op.operator_id
          AND l.status = 'active' AND l.valid_from <= now() AND (l.valid_to IS NULL OR l.valid_to > now())))
  )
  SELECT a.id, a.title, ARRAY[u.position, l.position, a.position, aa.position], f.id, f.content_type, f.byte_size,
    f.organization_id, w.operator_id, w.operation_id, f.sha256, asset.created_at
  FROM followed w
  JOIN course_units u ON u.course_version_id = w.course_version_id
  JOIN lessons l ON l.unit_id = u.id
  JOIN activities a ON a.lesson_id = l.id
  JOIN activity_assets aa ON aa.activity_id = a.id
  JOIN assets asset ON asset.id = aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id = asset.id AND f.organization_id = asset.owner_id
    AND f.sha256 = asset.digest AND f.content_type = asset.mime_type AND f.state = 'verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  JOIN content_manifest_items item ON item.manifest_id = w.manifest_id AND item.asset_id = asset.id
    AND item.digest = asset.digest AND item.usage_kind = 'instruction'
  JOIN asset_rights_grants pinned ON pinned.id = item.rights_grant_id AND pinned.asset_id = asset.id
    AND pinned.purpose = item.usage_kind AND pinned.revoked_at IS NULL
    AND pinned.valid_from <= now() AND (pinned.valid_to IS NULL OR pinned.valid_to > now())
  WHERE (becomuna_auth.curriculum_licensed_asset_right(w.license_id, w.course_version_id, w.operator_id, asset.id, item.usage_kind)
      OR EXISTS (SELECT 1 FROM asset_rights_grants g WHERE g.asset_id = asset.id AND g.grantee_id = w.operator_id
        AND g.purpose = item.usage_kind AND g.revoked_at IS NULL
        AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())))
    AND NOT EXISTS (SELECT 1 FROM content_withdrawals x JOIN content_manifests wm ON wm.id = x.manifest_id
      WHERE wm.course_version_id = w.course_version_id AND x.effective_at <= now()
        AND (x.item_id IS NULL OR EXISTS (SELECT 1 FROM content_manifest_items wi
          WHERE wi.id = x.item_id AND wi.asset_id = asset.id)))
$$;

CREATE FUNCTION becomuna_auth.read_staff_curriculum_file(
  p_session uuid, p_digest text, p_class uuid, p_activity uuid, p_asset uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_learning_staff(p_session, p_digest, p_class);
  RETURN QUERY SELECT f.* FROM file_upload_intents f WHERE f.id = p_asset AND EXISTS (
    SELECT 1 FROM becomuna_auth.released_class_files(p_class) x WHERE x.activity_id = p_activity AND x.asset_id = f.id);
END $$;

-- ---------------------------------------------------------------------------
-- Documents staff uploaded
-- ---------------------------------------------------------------------------

-- Evidence about a person. It opens only from the record it was given for.
CREATE FUNCTION becomuna_auth.document_is_about_a_person(p_document uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM document_versions v WHERE v.document_id = p_document AND (
    EXISTS (SELECT 1 FROM safeguarding_evidence x WHERE x.document_version_id = v.id)
    OR EXISTS (SELECT 1 FROM safeguarding_external_reports x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM health_compliance_records x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM return_to_participation_clearances x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM individual_access_grants x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM individual_data_disclosures x WHERE x.basis_evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM requirement_evidence x WHERE x.document_version_id = v.id)
    OR EXISTS (SELECT 1 FROM requirement_exceptions x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM learning_outcome_correction_requests x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM academic_progression_decisions x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM academic_recognition_decisions x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM class_repeat_authorizations x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM assessment_access_grants x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM assessment_result_reviews x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM verified_learning_time x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM funding_eligibility_evaluations x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM learner_benefit_entries x WHERE x.adjustment_evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM staffing_eligibility_decisions x WHERE x.evidence_id = v.id)
    OR EXISTS (SELECT 1 FROM credential_artifacts x WHERE x.document_version_id = v.id)))
$$;

-- Whether the person still keeps documents for a program.
CREATE FUNCTION becomuna_auth.may_keep_documents(p_session uuid, p_digest text, p_operation uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_document_keeper(p_session, p_digest, p_operation);
  RETURN true;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN false;
END $$;

-- Every version of an uploaded document the person may open, in the workspace
-- they are in. The list, the versions and the download all ask this. Someone
-- who has it only as the source of a launch gets the version that launch names.
CREATE FUNCTION becomuna_auth.openable_document_versions(
  p_session uuid, p_digest text, p_operation uuid, p_document uuid DEFAULT NULL
) RETURNS TABLE(document_id uuid, title text, version_id uuid, revision integer, added_at timestamptz, own boolean,
  launch_id uuid, launch_site_id uuid, file_id uuid, organization_id uuid, operation_id uuid, operation_name text,
  content_type text, byte_size integer, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH workplace AS (
    SELECT nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid AS id
  ), places AS MATERIALIZED (
    SELECT o.id FROM workplace w JOIN operations o ON o.operator_id = w.id AND o.status = 'active'
    WHERE (p_operation IS NULL OR o.id = p_operation) AND becomuna_auth.in_selected_workspace(o.id)
  ), kept AS MATERIALIZED (
    SELECT p.id FROM places p WHERE becomuna_auth.may_keep_documents(p_session, p_digest, p.id)
  ), launched AS MATERIALIZED (
    SELECT i.document_version_id AS version_id, l.id AS launch_id, l.site_id
    FROM places p JOIN launch_workflows l ON l.operation_id = p.id
    JOIN workplace w ON w.id = l.owner_id
    JOIN operation_sites s ON s.operation_id = p.id AND s.site_id = l.site_id
      AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
    JOIN entity_refs scope ON scope.kind = 'site' AND scope.site_id = l.site_id
      AND becomuna_auth.actor_covers(scope.id, 'manage_organization')
    JOIN launch_inputs i ON i.launch_id = l.id AND i.kind = 'document' AND i.redacted_at IS NULL
  ), reachable AS (
    SELECT v.id, true AS own FROM kept k
    JOIN file_upload_intents f ON f.operation_id = k.id AND f.actor_id = becomuna_auth.actor()
    JOIN document_versions v ON v.asset_id = f.activated_asset_id
    UNION ALL SELECT l.version_id, false FROM launched l
  ), allowed AS (
    SELECT r.id, bool_or(r.own) AS own FROM reachable r GROUP BY r.id
  )
  SELECT d.id, d.title, v.id, v.revision, v.created_at, a.own, source.launch_id, source.site_id,
    f.id, f.organization_id, f.operation_id, o.name, f.content_type, f.byte_size, f.sha256
  FROM allowed a
  JOIN document_versions v ON v.id = a.id
  JOIN documents d ON d.id = v.document_id AND d.classification = 'restricted'
  JOIN workplace w ON w.id = d.owner_id
  JOIN file_upload_intents f ON f.activated_asset_id = v.asset_id AND f.state = 'verified'
    AND f.organization_id = d.owner_id AND f.sha256 = v.digest
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  JOIN operations o ON o.id = f.operation_id
  LEFT JOIN LATERAL (SELECT l.launch_id, l.site_id FROM launched l WHERE l.version_id = v.id
    ORDER BY l.launch_id LIMIT 1) source ON true
  WHERE (p_document IS NULL OR d.id = p_document)
    AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = f.id)
    AND NOT becomuna_auth.document_is_about_a_person(d.id)
$$;

-- The document one version belongs to, with the versions the person may open,
-- newest first. Nothing when they may not open that version.
CREATE FUNCTION becomuna_auth.read_document_versions(p_session uuid, p_digest text, p_version uuid)
RETURNS TABLE(document_id uuid, title text, version_id uuid, revision integer, added_at timestamptz, own boolean,
  file_id uuid, file_name text, organization_id uuid, operation_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  RETURN QUERY
  WITH versions AS MATERIALIZED (
    SELECT * FROM becomuna_auth.openable_document_versions(p_session, p_digest, NULL,
      (SELECT v.document_id FROM document_versions v WHERE v.id = p_version)))
  SELECT v.document_id, v.title, v.version_id, v.revision, v.added_at, v.own, v.file_id, n.file_name,
    v.organization_id, v.operation_id, v.content_type, v.byte_size, v.sha256
  FROM versions v LEFT JOIN file_upload_names n ON n.upload_id = v.file_id
  WHERE EXISTS (SELECT 1 FROM versions chosen WHERE chosen.version_id = p_version)
  ORDER BY v.revision DESC;
END $$;

-- ---------------------------------------------------------------------------
-- The list
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.work_document_rows(p_session uuid, p_digest text, p_operation uuid, p_group text)
RETURNS TABLE(
  item_key text, group_code text, source text, title text, file_name text, context text,
  content_type text, byte_size integer, updated_at timestamptz, versions integer,
  document_id uuid, record_id uuid, person_id uuid,
  organization_id uuid, operation_id uuid, deployment_id uuid, class_id uuid, site_id uuid, revision_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid;
BEGIN
  IF v_organization IS NULL THEN RETURN; END IF;
  IF p_group IS NULL OR p_group = 'classes' THEN
    RETURN QUERY
    WITH taught AS MATERIALIZED (
      SELECT c.id, c.title, d.operation_id, o.operator_id
      FROM (SELECT DISTINCT s.class_id FROM class_staff_assignments s WHERE s.person_id = becomuna_auth.actor()
        AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())) mine
      JOIN classes c ON c.id = mine.class_id
      JOIN deployments d ON d.id = c.deployment_id
      JOIN operations o ON o.id = d.operation_id AND o.operator_id = v_organization
      WHERE (p_operation IS NULL OR d.operation_id = p_operation)
        AND becomuna_auth.in_selected_workspace(d.operation_id)
        AND becomuna_auth.may_open_class_work(p_session, p_digest, c.id)
    ), attached AS (
      SELECT a.id, a.title, f.asset_id, f.content_type, f.byte_size, t.id AS class_id, t.title AS class_title,
        t.operation_id, t.operator_id, u.verified_at,
        row_number() OVER (PARTITION BY a.id ORDER BY f.ordinality) AS place, count(*) OVER (PARTITION BY a.id) AS total
      FROM taught t
      CROSS JOIN LATERAL becomuna_auth.staff_assignment_files(t.id,
        ARRAY(SELECT x.id FROM assignments x WHERE x.class_id = t.id)) WITH ORDINALITY f
      JOIN assignments a ON a.id = f.assignment_id
      JOIN file_upload_intents u ON u.id = f.asset_id
    )
    SELECT 'assignment-attachment:' || x.id || ':' || x.asset_id, 'classes', 'assignment-attachment',
      CASE WHEN x.total > 1 THEN x.title || ', file ' || x.place ELSE x.title END, NULL::text, x.class_title,
      x.content_type, x.byte_size, x.verified_at, NULL::integer,
      x.asset_id, x.id, NULL::uuid, x.operator_id, x.operation_id, NULL::uuid, x.class_id, NULL::uuid, NULL::uuid
    FROM attached x
    UNION ALL
    SELECT 'class-curriculum:' || y.class_id || ':' || y.asset_id, 'classes', 'class-curriculum', y.activity_title,
      NULL::text, y.class_title, y.content_type, y.byte_size, y.added_at, NULL::integer,
      y.asset_id, y.activity_id, NULL::uuid, y.operator_id, y.operation_id, NULL::uuid, y.class_id, NULL::uuid, NULL::uuid
    FROM (SELECT DISTINCT ON (t.id, f.asset_id) f.*, t.id AS class_id, t.title AS class_title, t.operator_id
      FROM taught t CROSS JOIN LATERAL becomuna_auth.released_class_files(t.id) f
      ORDER BY t.id, f.asset_id, f.place) y;
  END IF;
  IF p_group IS NULL OR p_group = 'organization' THEN
    -- One line for each document: the newest version the person may open.
    RETURN QUERY
    SELECT DISTINCT ON (v.document_id) 'uploaded-document:' || v.document_id, 'organization', 'uploaded-document',
      v.title, n.file_name, v.operation_name, v.content_type, v.byte_size, v.added_at,
      CASE WHEN v.own THEN v.revision END, v.version_id, coalesce(v.launch_id, v.document_id), NULL::uuid,
      v.organization_id, v.operation_id, NULL::uuid, NULL::uuid, v.launch_site_id, NULL::uuid
    FROM becomuna_auth.openable_document_versions(p_session, p_digest, p_operation) v
    LEFT JOIN file_upload_names n ON n.upload_id = v.file_id
    ORDER BY v.document_id, v.revision DESC;
  END IF;
END $$;

-- One page of the list, newest first, optionally of one group, by name, or of
-- one person's or one class's record.
CREATE FUNCTION becomuna_auth.find_documents(
  p_session uuid, p_digest text, p_operation uuid, p_group text, p_query text,
  p_limit integer, p_after_at timestamptz, p_after_key text, p_person uuid DEFAULT NULL, p_class uuid DEFAULT NULL
) RETURNS TABLE(
  item_key text, group_code text, source text, title text, file_name text, context text,
  content_type text, byte_size integer, updated_at timestamptz, versions integer,
  document_id uuid, record_id uuid, person_id uuid, person_name text,
  organization_id uuid, operation_id uuid, deployment_id uuid, class_id uuid, site_id uuid,
  revision_id uuid, place text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_words text[];
BEGIN
  IF p_group IS NOT NULL AND p_group NOT IN ('mine', 'shared', 'classes', 'organization') THEN
    RAISE EXCEPTION 'document group is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_query IS NOT NULL THEN
    IF length(btrim(p_query)) NOT BETWEEN 1 AND 80 OR p_query ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'search text is not valid' USING ERRCODE = 'check_violation';
    END IF;
    v_words := array_remove(string_to_array(
      translate(lower(p_query), '-_/,.()''’&:', '            '), ' '), '');
    -- Punctuation alone names nothing.
    IF cardinality(v_words) = 0 THEN RETURN; END IF;
  END IF;
  RETURN QUERY
  WITH found AS MATERIALIZED (
    SELECT * FROM becomuna_auth.my_document_rows(p_session, p_digest, p_operation, p_group)
    UNION ALL
    SELECT * FROM becomuna_auth.work_document_rows(p_session, p_digest, p_operation, p_group)
  ), listed AS (
    -- An upload and the asset made from it share one id.
    SELECT f.*, coalesce(f.file_name, n.file_name) AS sent_name
    FROM found f LEFT JOIN file_upload_names n ON n.upload_id = f.document_id
    WHERE (p_group IS NULL OR f.group_code = p_group)
      AND (p_person IS NULL OR f.person_id = p_person)
      AND (p_class IS NULL OR f.class_id = p_class)
  )
  SELECT r.item_key, r.group_code, r.source, r.title, r.sent_name, r.context,
    r.content_type, r.byte_size, r.updated_at, r.versions, r.document_id, r.record_id,
    CASE WHEN r.person_id <> v_actor THEN r.person_id END,
    CASE WHEN r.person_id <> v_actor THEN btrim(p.given_name || ' ' || p.family_name) END,
    r.organization_id, r.operation_id, r.deployment_id, r.class_id, r.site_id, r.revision_id,
    to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  FROM listed r
  LEFT JOIN persons p ON p.id = r.person_id
  WHERE (v_words IS NULL OR becomuna_auth.search_name_matches(
      concat_ws(' ', r.title, r.sent_name, r.context,
        CASE WHEN r.person_id <> v_actor THEN p.given_name || ' ' || p.family_name END), v_words))
    AND (p_after_at IS NULL OR r.updated_at < p_after_at
      OR (r.updated_at = p_after_at AND r.item_key COLLATE "C" > p_after_key COLLATE "C"))
  ORDER BY r.updated_at DESC, r.item_key COLLATE "C"
  LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- As before, with the name each attachment was sent with.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_submission_review(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  submission_id uuid, revision_id uuid, recipient_id uuid, assignment_id uuid,
  evaluation_id uuid, learner_person_id uuid, given_name text, family_name text,
  state text, revision integer, expected_head integer, points numeric,
  feedback text, released_at timestamptz, response jsonb, assignment_title text,
  submitted_at timestamptz, releasable_grade_revision_id uuid, attachments jsonb
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s.submission_id,s.revision_id,s.recipient_id,s.assignment_id,
         s.evaluation_id,s.learner_person_id,s.given_name,s.family_name,
         s.state,s.revision,s.expected_head,s.points,s.feedback,s.released_at,
         CASE WHEN sr.submitted_at IS NOT NULL AND s.state IN ('submitted','reviewed','returned')
              THEN s.response END,
         a.title,sr.submitted_at,
         CASE WHEN head.state='finalized' AND head.released_at IS NULL
                    AND head.submission_revision_id=s.revision_id THEN head.id END,
         CASE WHEN sr.submitted_at IS NOT NULL AND s.state IN ('submitted','reviewed','returned')
           THEN coalesce((
             SELECT jsonb_agg(jsonb_build_object('assetId',sa.asset_id,'contentType',f.content_type,'fileName',
                               (SELECT n.file_name FROM public.file_upload_names n WHERE n.upload_id=f.id))
                              ORDER BY sa.id)
             FROM public.submission_assets sa
             JOIN public.file_upload_intents f ON f.activated_asset_id=sa.asset_id
             JOIN public.assignment_recipients ar ON ar.id=s.recipient_id
             JOIN public.class_enrollments ce ON ce.id=ar.class_enrollment_id
             WHERE sa.revision_id=s.revision_id AND f.state='verified'
               AND f.recipient_id=s.recipient_id AND f.actor_id=s.learner_person_id
               AND f.operation_id=ce.operation_id
           ),'[]'::jsonb) ELSE '[]'::jsonb END
  FROM becomuna_auth.class_submissions(p_class,p_limit,p_after) s
  JOIN public.assignments a ON a.id=s.assignment_id
  JOIN public.submission_revisions sr ON sr.id=s.revision_id
  LEFT JOIN LATERAL (
    SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=s.evaluation_id
    ORDER BY r.revision DESC LIMIT 1
  ) head ON true
  ORDER BY s.submission_id
$$;

REVOKE ALL ON FUNCTION becomuna_auth.name_file_upload(uuid,text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.assignment_file_names(uuid,text,uuid,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_staff_assignment_file(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.released_class_files(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_staff_curriculum_file(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.document_is_about_a_person(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.may_keep_documents(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.openable_document_versions(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_document_versions(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.work_document_rows(uuid,text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.find_documents(uuid,text,uuid,text,text,integer,timestamptz,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.name_file_upload(uuid,text,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.assignment_file_names(uuid,text,uuid,uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_staff_assignment_file(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_staff_curriculum_file(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_document_versions(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.find_documents(uuid,text,uuid,text,text,integer,timestamptz,text,uuid,uuid) TO becomuna_app;
