-- The documents a person may already open, in one list. Adds functions only.
--
-- 1. It adds no access and stores nothing. Each source starts from the
--    person's own rows, or from the organization they are working in, and
--    repeats the rule of the read that downloads that file. Where that read is
--    a function, the list asks the function itself.
-- 2. The file is still downloaded from its own record, which checks again and
--    keeps whatever record of the opening it already kept.
-- 3. Guardianship and custody papers are never listed, nor is anything from
--    health, safeguarding, student support or accommodations. For staff, an
--    application paper marked "other" is left out too, because nobody can
--    tell from its kind that it is not one of these.

-- A file the person sent with their own work, while its download allows it.
CREATE FUNCTION becomuna_auth.may_open_own_upload(p_session uuid, p_digest text, p_operation uuid, p_upload uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM becomuna_auth.read_file_upload(p_session, p_digest, p_operation, p_upload) f
    WHERE f.state = 'verified' AND f.activated_asset_id = f.id);
EXCEPTION WHEN insufficient_privilege OR no_data_found THEN
  RETURN false;
END $$;

-- A class whose submitted files the person may open as its teacher.
CREATE FUNCTION becomuna_auth.may_open_class_work(p_session uuid, p_digest text, p_class uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_learning_staff(p_session, p_digest, p_class);
  RETURN EXISTS (SELECT 1 FROM becomuna_auth.class_scope(p_class) c WHERE c.as_teacher);
EXCEPTION WHEN insufficient_privilege THEN
  RETURN false;
END $$;

-- How many times an official record has been issued, this one included.
CREATE FUNCTION becomuna_auth.issued_record_versions(p_issuance uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH RECURSIVE earlier AS (
    SELECT i.id, i.supersedes_id FROM academic_record_issuances i WHERE i.id = p_issuance
    UNION
    SELECT p.id, p.supersedes_id FROM earlier e JOIN academic_record_issuances p ON p.id = e.supersedes_id
  ) SELECT count(*)::integer FROM earlier
$$;

CREATE FUNCTION becomuna_auth.my_document_rows(
  p_session uuid, p_digest text, p_operation uuid, p_group text
) RETURNS TABLE(
  item_key text, group_code text, source text, title text, file_name text, context text,
  content_type text, byte_size integer, updated_at timestamptz, versions integer,
  document_id uuid, record_id uuid, person_id uuid,
  organization_id uuid, operation_id uuid, deployment_id uuid, class_id uuid, site_id uuid, revision_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid;
BEGIN
  IF p_group IS NULL OR p_group IN ('mine', 'shared') THEN
    -- Papers sent with an application of the person or a child they may enroll.
    RETURN QUERY
    WITH subjects AS (
      SELECT v_actor AS id
      UNION SELECT g.dependent_id FROM guardian_authorities g WHERE g.guardian_id = v_actor
    )
    SELECT 'application-document:' || x.document_id, CASE WHEN s.id = v_actor THEN 'mine' ELSE 'shared' END,
      'application-document', CASE x.kind WHEN 'proof_of_age' THEN 'Proof of age'
        WHEN 'proof_of_address' THEN 'Proof of address'
        WHEN 'prior_records' THEN 'Records from an earlier school' ELSE 'Application document' END,
      x.file_name, d.name, x.content_type, x.byte_size, x.added_at, NULL::integer,
      x.document_id, a.id, a.person_id, o.operator_id, o.id, d.id, NULL::uuid, NULL::uuid, NULL::uuid
    FROM subjects s
    JOIN applications a ON a.person_id = s.id
    JOIN deployments d ON d.id = a.deployment_id
    JOIN operations o ON o.id = d.operation_id
    CROSS JOIN LATERAL becomuna_auth.application_documents_readback(a.id) x
    WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(s.id)
      AND x.kind IN ('proof_of_age', 'proof_of_address', 'prior_records', 'other');

    -- Issued transcripts and diplomas, the latest of each.
    RETURN QUERY
    WITH subjects AS (
      SELECT v_actor AS id
      UNION SELECT g.dependent_id FROM guardian_authorities g WHERE g.guardian_id = v_actor
    )
    SELECT 'official-record:' || i.id, CASE WHEN s.id = v_actor THEN 'mine' ELSE 'shared' END,
      'official-record', CASE i.kind WHEN 'diploma' THEN 'Diploma' ELSE 'Transcript' END,
      NULL::text, org.name, 'application/pdf', NULL::integer, i.issued_at,
      becomuna_auth.issued_record_versions(i.id),
      i.id, i.id, s.id, i.issuer_id, i.operation_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM subjects s
    JOIN academic_student_records r ON r.person_id = s.id
    JOIN academic_record_issuances i ON i.student_record_id = r.id AND i.kind IN ('transcript', 'diploma')
    JOIN organizations org ON org.id = i.issuer_id
    WHERE becomuna_auth.school_ops_issuance_current(i.id)
      AND (s.id = v_actor OR becomuna_auth.can_guardian_read_achievement(s.id, i.operation_id, 'academic_records'))
      AND becomuna_auth.may_read_official_record(r.id, i.operation_id);

    -- Current certificates and badges.
    RETURN QUERY
    WITH subjects AS (
      SELECT v_actor AS id
      UNION SELECT g.dependent_id FROM guardian_authorities g WHERE g.guardian_id = v_actor
    )
    SELECT 'credential:' || i.id, CASE WHEN s.id = v_actor THEN 'mine' ELSE 'shared' END,
      'credential', c.title, NULL::text, c.issuer_name,
      CASE c.award_kind WHEN 'digital_badge' THEN 'image/svg+xml' ELSE 'application/pdf' END,
      NULL::integer, i.issued_at, NULL::integer,
      i.id, i.id, s.id, i.issuer_id, o.id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM subjects s
    JOIN credential_issuances i ON i.person_id = s.id
    JOIN credential_versions v ON v.id = i.credential_version_id
    LEFT JOIN classes cl ON cl.id = v.award_class_id
    JOIN deployments d ON d.id = coalesce(v.award_deployment_id, cl.deployment_id)
    JOIN operations o ON o.id = d.operation_id AND o.operator_id = i.issuer_id
    CROSS JOIN LATERAL becomuna_auth.my_source_backed_credentials(i.issuer_id, 1, NULL, i.id, s.id, o.id) c
    WHERE c.status = 'current' AND c.award_kind IN ('completion_certificate', 'digital_badge');

    -- Files bought for the person, or by them for a child.
    RETURN QUERY
    SELECT 'material:' || m.entitlement_id, CASE WHEN m.beneficiary_id = v_actor THEN 'mine' ELSE 'shared' END,
      'material', m.title, m.file_name, org.name, f.content_type, f.byte_size, m.received_at, NULL::integer,
      m.entitlement_id, m.material_id, m.beneficiary_id, f.organization_id, f.operation_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM becomuna_auth.accessible_materials(v_actor) m
    JOIN file_upload_intents f ON f.activated_asset_id = m.asset_id AND f.state = 'verified'
    JOIN assets a ON a.id = f.activated_asset_id AND a.digest = f.sha256 AND a.owner_id = f.organization_id
    JOIN organizations org ON org.id = f.organization_id;
  END IF;

  IF p_group IS NULL OR p_group = 'mine' THEN
    -- Files the person sent with the latest version of their own work.
    RETURN QUERY
    SELECT 'submission:' || f.id, 'mine', 'submission', a.title, NULL::text, c.title,
      f.content_type, f.byte_size, sent.submitted_at, sent.revision,
      f.id, a.id, v_actor, f.organization_id, f.operation_id, NULL::uuid, c.id, NULL::uuid, NULL::uuid
    FROM enrollments e
    JOIN class_enrollments ce ON ce.enrollment_id = e.id AND ce.person_id = e.person_id
    JOIN classes c ON c.id = ce.class_id
    JOIN assignment_recipients ar ON ar.class_enrollment_id = ce.id
    JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id
    JOIN assignments a ON a.id = rev.assignment_id
    JOIN submissions s ON s.recipient_id = ar.id
    JOIN LATERAL (SELECT x.id, x.submitted_at, x.revision FROM submission_revisions x
      WHERE x.submission_id = s.id AND x.submitted_at IS NOT NULL ORDER BY x.revision DESC LIMIT 1) sent ON true
    JOIN submission_assets sa ON sa.revision_id = sent.id
    JOIN file_upload_intents f ON f.activated_asset_id = sa.asset_id AND f.actor_id = v_actor
    WHERE e.person_id = v_actor
      AND (p_operation IS NULL OR f.operation_id = p_operation)
      AND becomuna_auth.in_selected_workspace(f.operation_id)
      AND becomuna_auth.may_open_own_upload(p_session, p_digest, f.operation_id, f.id);
  END IF;

  IF p_group IS NULL OR p_group = 'shared' THEN
    -- Copies a school released to the person, until they end. A copy of a
    -- record the person can open anyway is already listed.
    RETURN QUERY
    SELECT 'released-record:' || r.id, 'shared', 'released-record',
      CASE i.kind WHEN 'diploma' THEN 'Diploma' ELSE 'Transcript' END,
      NULL::text, org.name, 'application/pdf', NULL::integer, r.created_at, NULL::integer,
      r.id, r.id, s.person_id, i.issuer_id, r.operation_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM credential_releases r
    JOIN academic_record_issuances i ON i.id = r.issuance_id AND i.kind IN ('transcript', 'diploma')
    JOIN academic_student_records s ON s.id = i.student_record_id
    JOIN organizations org ON org.id = i.issuer_id
    WHERE r.recipient_id = v_actor AND r.state = 'authorized' AND r.expires_at > clock_timestamp()
      AND becomuna_auth.school_ops_issuance_current(r.issuance_id)
      AND (r.purpose <> 'guardian' OR becomuna_auth.school_ops_person_guards(v_actor, s.person_id))
      AND NOT becomuna_auth.may_read_official_record(s.id, i.operation_id);
  END IF;

  IF p_group IS NULL OR p_group = 'classes' THEN
    -- Files with published assignments given to the person.
    RETURN QUERY
    WITH given AS MATERIALIZED (
      SELECT a.id, a.title, c.id AS class_id, c.title AS class_title, max(rev.published_at) AS published_at
      FROM enrollments e
      JOIN class_enrollments ce ON ce.enrollment_id = e.id AND ce.person_id = e.person_id AND ce.state = 'active'
      JOIN assignment_recipients ar ON ar.class_enrollment_id = ce.id
      JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id AND rev.published_at <= now()
      JOIN assignments a ON a.id = rev.assignment_id AND a.class_id = ce.class_id AND a.state = 'published'
      JOIN classes c ON c.id = a.class_id
      WHERE e.person_id = v_actor AND (p_operation IS NULL OR ce.operation_id = p_operation)
        AND becomuna_auth.in_selected_workspace(ce.operation_id)
      GROUP BY a.id, c.id
    ), files AS (
      SELECT DISTINCT ON (g.id, f.asset_id) g.*, f.asset_id, f.position, f.content_type, f.byte_size,
        f.organization_id, f.operation_id
      FROM given g
      CROSS JOIN LATERAL becomuna_auth.read_learner_assignment_files(p_session, p_digest, g.class_id, g.id) f
      ORDER BY g.id, f.asset_id, f.position
    )
    SELECT 'assignment-file:' || x.id || ':' || x.asset_id, 'classes', 'assignment-file',
      CASE WHEN count(*) OVER (PARTITION BY x.id) > 1 THEN x.title || ', file ' ||
        row_number() OVER (PARTITION BY x.id ORDER BY x.position, x.asset_id) ELSE x.title END,
      NULL::text, x.class_title, x.content_type, x.byte_size, x.published_at, NULL::integer,
      x.asset_id, x.id, NULL::uuid, x.organization_id, x.operation_id, NULL::uuid, x.class_id, NULL::uuid, NULL::uuid
    FROM files x;

    -- Materials of the published curriculum of a class the person is in.
    RETURN QUERY
    SELECT DISTINCT ON (c.id, f.asset_id) 'class-material:' || c.id || ':' || f.asset_id, 'classes', 'class-material',
      a.title, NULL::text, c.title, f.content_type, f.byte_size, asset.created_at, NULL::integer,
      f.asset_id, a.id, NULL::uuid, f.class_organization_id, f.operation_id, NULL::uuid, c.id, NULL::uuid, NULL::uuid
    FROM enrollments e
    JOIN class_enrollments ce ON ce.enrollment_id = e.id AND ce.person_id = e.person_id AND ce.state = 'active'
    JOIN classes c ON c.id = ce.class_id
    JOIN class_curriculum_adoptions cca ON cca.class_id = c.id
      AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
    JOIN course_adoptions ca ON ca.id = cca.adoption_id
    JOIN course_units u ON u.course_version_id = ca.course_version_id
    JOIN lessons l ON l.unit_id = u.id
    JOIN activities a ON a.lesson_id = l.id
    JOIN activity_assets aa ON aa.activity_id = a.id
    JOIN assets asset ON asset.id = aa.asset_id
    CROSS JOIN LATERAL becomuna_auth.read_learner_curriculum_file(p_session, p_digest, c.id, a.id, aa.asset_id) f
    WHERE e.person_id = v_actor AND (p_operation IS NULL OR ce.operation_id = p_operation)
      AND becomuna_auth.in_selected_workspace(ce.operation_id)
    ORDER BY c.id, f.asset_id, u.position, l.position, a.position;

    -- Files learners sent, in classes the person teaches in this workspace.
    IF v_organization IS NOT NULL THEN
      RETURN QUERY
      WITH taught AS MATERIALIZED (
        SELECT c.id, c.title, d.operation_id, o.operator_id
        FROM (SELECT DISTINCT s.class_id FROM class_staff_assignments s WHERE s.person_id = v_actor
          AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())) mine
        JOIN classes c ON c.id = mine.class_id
        JOIN deployments d ON d.id = c.deployment_id
        JOIN operations o ON o.id = d.operation_id
        WHERE (p_operation IS NULL OR d.operation_id = p_operation)
          AND becomuna_auth.in_selected_workspace(d.operation_id)
          AND becomuna_auth.may_open_class_work(p_session, p_digest, c.id)
      )
      SELECT 'student-work:' || sent.id || ':' || f.id, 'classes', 'student-work', a.title, NULL::text, t.title,
        f.content_type, f.byte_size, sent.submitted_at, sent.revision,
        f.id, a.id, ce.person_id, t.operator_id, t.operation_id, NULL::uuid, t.id, NULL::uuid, sent.id
      FROM taught t
      JOIN class_enrollments ce ON ce.class_id = t.id
      JOIN assignment_recipients ar ON ar.class_enrollment_id = ce.id
      JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id
      JOIN assignments a ON a.id = rev.assignment_id
      JOIN submissions s ON s.recipient_id = ar.id AND s.state IN ('submitted', 'reviewed', 'returned')
      JOIN LATERAL (SELECT x.id, x.submitted_at, x.revision FROM submission_revisions x
        WHERE x.submission_id = s.id AND x.submitted_at IS NOT NULL ORDER BY x.revision DESC LIMIT 1) sent ON true
      JOIN submission_assets sa ON sa.revision_id = sent.id
      JOIN file_upload_intents f ON f.activated_asset_id = sa.asset_id AND f.state = 'verified'
        AND f.operation_id = ce.operation_id AND f.recipient_id = ar.id AND f.actor_id = ce.person_id;
    END IF;
  END IF;

  IF v_organization IS NOT NULL AND (p_group IS NULL OR p_group = 'organization') THEN
    -- Certificates and permits of the sites the person manages.
    RETURN QUERY
    SELECT 'site-document:' || c.id, 'organization', 'site-document', c.title, x.file_name, s.name,
      f.content_type, f.byte_size, c.updated_at, NULL::integer,
      c.id, c.id, NULL::uuid, c.organization_id, NULL::uuid, NULL::uuid, NULL::uuid, s.id, NULL::uuid
    FROM sites s
    JOIN entity_refs scope ON scope.site_id = s.id AND scope.kind = 'site'
    JOIN site_compliance_documents c ON c.site_id = s.id AND c.organization_id = s.owner_id AND c.archived_at IS NULL
    JOIN site_compliance_uploads x ON x.upload_id = c.file_upload_id AND x.scanned_at IS NOT NULL
    JOIN file_upload_intents f ON f.id = x.upload_id AND f.state = 'verified'
    WHERE s.owner_id = v_organization AND becomuna_auth.actor_covers(scope.id, 'manage_organization');

    -- Papers sent with applications the person reviews.
    RETURN QUERY
    WITH reviewed AS MATERIALIZED (
      SELECT o.id, o.operator_id FROM operations o
      JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = o.id
      WHERE o.operator_id = v_organization AND o.status = 'active'
        AND (p_operation IS NULL OR o.id = p_operation)
        AND becomuna_auth.in_selected_workspace(o.id)
        AND becomuna_auth.actor_covers(scope.id, 'write_enrollment')
    )
    SELECT 'application-document:' || x.upload_id, 'organization', 'application-document',
      CASE x.kind WHEN 'proof_of_age' THEN 'Proof of age' WHEN 'proof_of_address' THEN 'Proof of address'
        ELSE 'Records from an earlier school' END,
      x.file_name, d.name, f.content_type, f.byte_size, x.scanned_at, NULL::integer,
      x.upload_id, a.id, a.person_id, r.operator_id, r.id, d.id, NULL::uuid, NULL::uuid, NULL::uuid
    FROM reviewed r
    JOIN deployments d ON d.operation_id = r.id
    JOIN applications a ON a.deployment_id = d.id
    JOIN application_documents x ON x.application_id = a.id AND x.removed_at IS NULL AND x.scanned_at IS NOT NULL
      AND x.kind IN ('proof_of_age', 'proof_of_address', 'prior_records')
    JOIN file_upload_intents f ON f.id = x.upload_id
    WHERE NOT becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id);

    -- Transcripts and diplomas issued where the person keeps the records.
    RETURN QUERY
    WITH kept AS MATERIALIZED (
      SELECT o.id FROM operations o
      WHERE o.operator_id = v_organization AND o.status = 'active'
        AND (p_operation IS NULL OR o.id = p_operation)
        AND becomuna_auth.in_selected_workspace(o.id)
        AND becomuna_auth.keeps_official_records(o.id)
    )
    SELECT 'official-record:' || i.id, 'organization', 'official-record',
      CASE i.kind WHEN 'diploma' THEN 'Diploma' ELSE 'Transcript' END,
      NULL::text, org.name, 'application/pdf', NULL::integer, i.issued_at,
      becomuna_auth.issued_record_versions(i.id),
      i.id, i.id, r.person_id, i.issuer_id, i.operation_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM kept k
    JOIN academic_record_issuances i ON i.operation_id = k.id AND i.kind IN ('transcript', 'diploma')
    JOIN academic_student_records r ON r.id = i.student_record_id AND r.institution_id = v_organization
    JOIN organizations org ON org.id = i.issuer_id
    WHERE becomuna_auth.school_ops_issuance_current(i.id) AND r.person_id <> v_actor
      AND NOT becomuna_auth.can_guardian_read_achievement(r.person_id, i.operation_id, 'academic_records');
  END IF;
END $$;

-- One page of the list, newest first, optionally of one group or by name.
CREATE FUNCTION becomuna_auth.my_documents(
  p_session uuid, p_digest text, p_operation uuid, p_group text, p_query text,
  p_limit integer, p_after_at timestamptz, p_after_key text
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
  SELECT r.item_key, r.group_code, r.source, r.title, r.file_name, r.context,
    r.content_type, r.byte_size, r.updated_at, r.versions, r.document_id, r.record_id,
    CASE WHEN r.person_id <> v_actor THEN r.person_id END,
    CASE WHEN r.person_id <> v_actor THEN btrim(p.given_name || ' ' || p.family_name) END,
    r.organization_id, r.operation_id,
    r.deployment_id, r.class_id, r.site_id, r.revision_id,
    to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  FROM becomuna_auth.my_document_rows(p_session, p_digest, p_operation, p_group) r
  LEFT JOIN persons p ON p.id = r.person_id
  WHERE (p_group IS NULL OR r.group_code = p_group)
    AND (v_words IS NULL OR becomuna_auth.search_name_matches(
      concat_ws(' ', r.title, r.file_name, r.context,
        CASE WHEN r.person_id <> v_actor THEN p.given_name || ' ' || p.family_name END), v_words))
    AND (p_after_at IS NULL OR r.updated_at < p_after_at
      OR (r.updated_at = p_after_at AND r.item_key COLLATE "C" > p_after_key COLLATE "C"))
  ORDER BY r.updated_at DESC, r.item_key COLLATE "C"
  LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.may_open_own_upload(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.may_open_class_work(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.issued_record_versions(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_document_rows(uuid,text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_documents(uuid,text,uuid,text,text,integer,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_documents(uuid,text,uuid,text,text,integer,timestamptz,text) TO becomuna_app;
