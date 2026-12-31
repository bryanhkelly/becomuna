-- 0313-documents-and-course-versions: files people were still missing, and a
-- new version of a course written by hand.
--
-- 1. A published course becomes the draft of its next version. What its
--    author changed is new; every lesson and activity kept takes along its
--    guides, instructions, files, objectives, planned work and session plans.
--    Classes stay on the version they use. An imported course gets its next
--    version from its plan, never here.
-- 2. Staff who may list the certificates and badges of a class or program
--    open the file of one, under the same rule as that list.
-- 3. Files in a private conversation between adults. Nobody can add one where
--    anyone may be under 18, or where the conversation is about a child.
-- 4. The list of documents (0301) names the certificates of one person or
--    class, and the files of imported course plans.
-- Adds one table and functions; replaced functions keep their signatures. No
-- stored row changes.

-- ---------------------------------------------------------------------------
-- 1. The next version of a course written by hand
-- ---------------------------------------------------------------------------

-- Why the next version cannot start from this one, or null when it can.
CREATE FUNCTION becomuna_auth.course_revision_block(p_source uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM curriculum_external_refs r JOIN course_versions v ON v.id = r.course_version_id
      WHERE v.course_id = c.id) THEN 'this course comes from an imported plan'
    WHEN c.code IS NULL THEN 'this course has no code'
    WHEN EXISTS (SELECT 1 FROM course_versions v WHERE v.course_id = c.id AND v.state = 'draft') THEN 'this course already has a draft'
    WHEN EXISTS (SELECT 1 FROM course_versions v WHERE v.course_id = c.id AND v.revision > source.revision) THEN 'this course has a later version'
  END
  FROM course_versions source JOIN courses c ON c.id = source.course_id WHERE source.id = p_source
$$;

-- What a version is made of, for its authors, to start the next one from.
CREATE FUNCTION becomuna_auth.course_version_outline(p_course_version uuid)
RETURNS TABLE (title text, revision integer, block text, units jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT v.title, v.revision, becomuna_auth.course_revision_block(v.id), coalesce((
    SELECT jsonb_agg(jsonb_build_object('title', u.title, 'lessons', coalesce((
      SELECT jsonb_agg(jsonb_build_object('lessonId', l.id, 'title', l.title, 'activities', coalesce((
        SELECT jsonb_agg(jsonb_build_object('activityId', a.id, 'title', a.title, 'kind', a.kind) ORDER BY a.position)
        FROM activities a WHERE a.lesson_id = l.id), '[]')) ORDER BY l.position)
      FROM lessons l WHERE l.unit_id = u.id), '[]')) ORDER BY u.position)
    FROM course_units u WHERE u.course_version_id = v.id), '[]')
  FROM course_versions v JOIN (SELECT becomuna_auth.may_write_course(p_course_version) AS writes) access ON access.writes
  WHERE v.id = p_course_version
$$;

-- p_structure is what author_curriculum takes. A lesson or activity in it may
-- name the one it was: "fromLessonId", "fromActivityId".
CREATE FUNCTION becomuna_auth.revise_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_source uuid, p_version uuid, p_title text, p_structure jsonb
) RETURNS TABLE (course_id uuid, course_version_id uuid, revision integer, state text, unit_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid; v_course courses%ROWTYPE; v_source course_versions%ROWTYPE; v_prior course_versions%ROWTYPE;
  v_block text; v_revision integer; v_units integer; v_lessons jsonb; v_activities jsonb; v_plans jsonb; v_sessions jsonb;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT c.* INTO v_course FROM course_versions v JOIN courses c ON c.id = v.course_id
    JOIN operations o ON o.id = p_operation AND o.operator_id = c.publisher_id WHERE v.id = p_source;
  IF v_course.id IS NULL THEN
    RAISE EXCEPTION 'course unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  -- Two people starting the next version at once: the second finds the first.
  PERFORM 1 FROM courses c WHERE c.id = v_course.id FOR UPDATE;
  SELECT * INTO v_prior FROM course_versions v WHERE v.id = p_version;
  IF FOUND THEN
    IF v_prior.course_id <> v_course.id OR v_prior.title <> p_title OR jsonb_typeof(p_structure) IS DISTINCT FROM 'array'
      OR (SELECT count(*) FROM course_units u WHERE u.course_version_id = v_prior.id) <> jsonb_array_length(p_structure) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_course.id, v_prior.id, v_prior.revision, v_prior.state,
      (SELECT count(*)::integer FROM course_units u WHERE u.course_version_id = v_prior.id);
    RETURN;
  END IF;
  v_block := becomuna_auth.course_revision_block(p_source);
  IF v_block IS NOT NULL THEN RAISE EXCEPTION '%', v_block USING ERRCODE='check_violation'; END IF;
  SELECT * INTO v_source FROM course_versions v WHERE v.id = p_source;
  IF jsonb_typeof(p_structure) IS DISTINCT FROM 'array' OR octet_length(p_structure::text) > 4000000 THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE='check_violation';
  END IF;

  v_revision := v_source.revision + 1;
  SELECT a.unit_count INTO v_units FROM becomuna_auth.author_curriculum(
    p_session, p_digest, p_operation, v_course.id, p_version, p_title, v_course.code, v_revision, p_structure) a;
  UPDATE course_versions v SET language = v_source.language WHERE v.id = p_version;

  -- Each kept lesson and activity: the one it was, and the one it is now.
  SELECT coalesce(jsonb_agg(jsonb_build_object('was', l.value->>'fromLessonId', 'is', l.value->>'id')), '[]') INTO v_lessons
    FROM jsonb_array_elements(p_structure) u CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') l
    WHERE nullif(l.value->>'fromLessonId', '') IS NOT NULL;
  SELECT coalesce(jsonb_agg(jsonb_build_object('was', a.value->>'fromActivityId', 'is', a.value->>'id')), '[]') INTO v_activities
    FROM jsonb_array_elements(p_structure) u CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') l
    CROSS JOIN LATERAL jsonb_array_elements(l.value->'activities') a
    WHERE nullif(a.value->>'fromActivityId', '') IS NOT NULL;
  IF (SELECT count(*) <> count(DISTINCT x.was) FROM jsonb_to_recordset(v_lessons) x(was uuid))
    OR (SELECT count(*) <> count(DISTINCT x.was) FROM jsonb_to_recordset(v_activities) x(was uuid))
    OR EXISTS (SELECT 1 FROM jsonb_to_recordset(v_lessons) x(was uuid) WHERE NOT EXISTS (
      SELECT 1 FROM lessons l JOIN course_units u ON u.id = l.unit_id WHERE l.id = x.was AND u.course_version_id = p_source))
    OR EXISTS (SELECT 1 FROM jsonb_to_recordset(v_activities) x(was uuid) WHERE NOT EXISTS (
      SELECT 1 FROM activities a JOIN lessons l ON l.id = a.lesson_id JOIN course_units u ON u.id = l.unit_id
      WHERE a.id = x.was AND u.course_version_id = p_source)) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE='check_violation';
  END IF;

  UPDATE activities n SET configuration = a.configuration
    FROM jsonb_to_recordset(v_activities) x(was uuid, "is" uuid) JOIN activities a ON a.id = x.was WHERE n.id = x."is";
  INSERT INTO activity_assets(id, activity_id, asset_id, position)
    SELECT gen_random_uuid(), x."is", f.asset_id, f.position
    FROM jsonb_to_recordset(v_activities) x(was uuid, "is" uuid) JOIN activity_assets f ON f.activity_id = x.was;
  INSERT INTO activity_competencies(id, activity_id, competency_version_id)
    SELECT gen_random_uuid(), x."is", c.competency_version_id
    FROM jsonb_to_recordset(v_activities) x(was uuid, "is" uuid) JOIN activity_competencies c ON c.activity_id = x.was;

  UPDATE lessons n SET required = l.required
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lessons l ON l.id = x.was WHERE n.id = x."is";
  INSERT INTO lesson_teacher_guides(lesson_id, body, updated_by, updated_at)
    SELECT x."is", g.body, g.updated_by, g.updated_at
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lesson_teacher_guides g ON g.lesson_id = x.was;
  INSERT INTO lesson_facilitator_guides(lesson_id, body, updated_by, updated_at)
    SELECT x."is", g.body, g.updated_by, g.updated_at
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lesson_facilitator_guides g ON g.lesson_id = x.was;
  INSERT INTO lesson_staff_files(lesson_id, asset_id, position, title, kind)
    SELECT x."is", f.asset_id, f.position, f.title, f.kind
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lesson_staff_files f ON f.lesson_id = x.was;
  INSERT INTO lesson_objectives(lesson_id, position, body, competency_version_id)
    SELECT x."is", o.position, o.body, o.competency_version_id
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lesson_objectives o ON o.lesson_id = x.was;
  INSERT INTO lesson_planned_assignments(lesson_id, key, position, planned_id, title, instructions, points, grade_category, rubric)
    SELECT x."is", w.key, w.position, w.planned_id, w.title, w.instructions, w.points, w.grade_category, w.rubric
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lesson_planned_assignments w ON w.lesson_id = x.was;
  INSERT INTO lesson_planned_assessments(lesson_id, key, position, assessment_version_id, purpose, grade_category, question_keys)
    SELECT x."is", w.key, w.position, w.assessment_version_id, w.purpose, w.grade_category, w.question_keys
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN lesson_planned_assessments w ON w.lesson_id = x.was;
  INSERT INTO question_objectives(lesson_id, assessment_key, question_key, objective_position)
    SELECT x."is", q.assessment_key, q.question_key, q.objective_position
    FROM jsonb_to_recordset(v_lessons) x(was uuid, "is" uuid) JOIN question_objectives q ON q.lesson_id = x.was;

  INSERT INTO course_version_details(course_version_id, description, audience, prerequisites, minutes, recommended_credits, ai_assisted)
    SELECT p_version, d.description, d.audience, d.prerequisites, d.minutes, d.recommended_credits, d.ai_assisted
    FROM course_version_details d WHERE d.course_version_id = p_source;
  INSERT INTO course_grading_plans(course_version_id, rules)
    SELECT p_version, g.rules FROM course_grading_plans g WHERE g.course_version_id = p_source;

  -- A planned session keeps the lessons that are still here, and goes when
  -- none are. A new lesson is in no session until someone plans it.
  SELECT coalesce(jsonb_agg(jsonb_build_object('was', d.id, 'is', gen_random_uuid())), '[]') INTO v_plans
    FROM course_delivery_plans d WHERE d.course_version_id = p_source;
  INSERT INTO course_delivery_plans(id, course_version_id, key, position, mode, required_asset_keys, optional_asset_keys)
    SELECT x."is", p_version, d.key, d.position, d.mode, d.required_asset_keys, d.optional_asset_keys
    FROM jsonb_to_recordset(v_plans) x(was uuid, "is" uuid) JOIN course_delivery_plans d ON d.id = x.was;
  SELECT coalesce(jsonb_agg(jsonb_build_object('was', s.id, 'is', gen_random_uuid(), 'plan', x."is", 'place', s.place)), '[]') INTO v_sessions
    FROM jsonb_to_recordset(v_plans) x(was uuid, "is" uuid) CROSS JOIN LATERAL (
      SELECT p.id, row_number() OVER (ORDER BY p.position) AS place FROM course_plan_sessions p
      WHERE p.delivery_plan_id = x.was AND (
        NOT EXISTS (SELECT 1 FROM course_plan_session_lessons k WHERE k.session_id = p.id)
        OR EXISTS (SELECT 1 FROM course_plan_session_lessons k JOIN jsonb_to_recordset(v_lessons) l(was uuid) ON l.was = k.lesson_id
          WHERE k.session_id = p.id))) s;
  INSERT INTO course_plan_sessions(id, delivery_plan_id, key, position, title, minutes)
    SELECT x."is", x.plan, s.key, x.place, s.title, s.minutes
    FROM jsonb_to_recordset(v_sessions) x(was uuid, "is" uuid, plan uuid, place integer) JOIN course_plan_sessions s ON s.id = x.was;
  INSERT INTO course_plan_session_lessons(session_id, lesson_id, position)
    SELECT x."is", l."is", row_number() OVER (PARTITION BY x."is" ORDER BY k.position)
    FROM jsonb_to_recordset(v_sessions) x(was uuid, "is" uuid) JOIN course_plan_session_lessons k ON k.session_id = x.was
    JOIN jsonb_to_recordset(v_lessons) l(was uuid, "is" uuid) ON l.was = k.lesson_id;

  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (gen_random_uuid(), 'curriculum.version_started', 'course_version', p_version, now(),
    jsonb_build_object('actorId', v_actor, 'courseId', v_course.id, 'previousVersionId', p_source, 'revision', v_revision));
  RETURN QUERY SELECT v_course.id, p_version, v_revision, 'draft'::text, v_units;
END $$;

-- ---------------------------------------------------------------------------
-- 2. The file of an issued certificate or badge, for staff
-- ---------------------------------------------------------------------------

-- Those who may list it: staff who issue or revoke learning credentials there
-- and hold a grant for this learner (0057).
CREATE FUNCTION becomuna_auth.staff_may_read_award(p_issuance uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM credential_issuances i JOIN credential_versions v ON v.id = i.credential_version_id AND v.award_kind IS NOT NULL
    LEFT JOIN classes c ON c.id = v.award_class_id
    JOIN deployments d ON d.id = coalesce(v.award_deployment_id, c.deployment_id)
    CROSS JOIN unnest(ARRAY['issue_learning_credential', 'revoke_learning_credential']) need(permission)
    WHERE i.id = p_issuance AND i.person_id <> becomuna_auth.actor()
      AND becomuna_auth.in_selected_workspace(d.operation_id)
      AND becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, need.permission)
      AND CASE WHEN c.id IS NOT NULL THEN becomuna_auth.effective_grant(i.person_id, d.operation_id, d.id, c.id, need.permission)
        ELSE becomuna_auth.deployment_award_recipient_allowed(v.id, i.award_enrollment_id, need.permission) END)
$$;

-- What the certificate says, all of it frozen when it was issued.
CREATE FUNCTION becomuna_auth.staff_award(p_session uuid, p_digest text, p_issuance uuid)
RETURNS TABLE (issuance_id uuid, credential_version_id uuid, issued_at timestamptz, expires_at timestamptz, award_kind text,
  title text, issuer_name text, class_title text, recipient_name text, award_source text, verified_minutes text,
  verification_code text, skills text[], signatory_name text, signatory_title text, delivered_by text, has_logo boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.staff_may_read_award(p_issuance) THEN
    RAISE EXCEPTION 'credential unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT i.id, v.id, i.issued_at, i.expires_at, v.award_kind, i.snapshot->>'title', i.snapshot->>'issuerName',
    i.snapshot->>'classTitle', i.snapshot->>'recipientName',
    CASE WHEN v.award_class_id IS NOT NULL THEN 'class_completion' WHEN v.requires_completion THEN 'program_completion'
      ELSE 'verified_activity_time' END,
    i.snapshot->>'verifiedMinutes', i.verification_code, v.skills, v.signatory_name, v.signatory_title,
    i.snapshot->>'deliveredBy', i.snapshot ? 'logoUploadId'
  FROM credential_issuances i JOIN credential_versions v ON v.id = i.credential_version_id
  WHERE i.id = p_issuance AND becomuna_auth.credential_status(i.id) = 'current';
END $$;

-- The file the learner got, once there is one, and the logo to make one with.
CREATE FUNCTION becomuna_auth.staff_award_files(p_session uuid, p_digest text, p_issuance uuid)
RETURNS TABLE (kind text, asset_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.staff_may_read_award(p_issuance) THEN
    RAISE EXCEPTION 'credential unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  (SELECT 'file', a.id, a.owner_id, a.mime_type, u.byte_size, a.digest
    FROM credential_artifacts ca JOIN document_versions dv ON dv.id = ca.document_version_id JOIN assets a ON a.id = dv.asset_id
    JOIN credential_artifact_uploads x ON x.upload_id = a.id AND x.issuance_id = ca.issuance_id
      AND x.document_version_id = dv.id AND x.document_id = dv.document_id
    JOIN file_upload_intents u ON u.id = x.upload_id AND u.activated_asset_id = a.id
    WHERE ca.issuance_id = p_issuance AND dv.digest = a.digest AND u.sha256 = a.digest AND u.state = 'verified'
      AND a.mime_type IN ('application/pdf', 'image/svg+xml')
    ORDER BY ca.id LIMIT 1)
  UNION ALL
  SELECT 'logo', u.id, u.organization_id, u.content_type, u.byte_size, u.sha256
  FROM credential_issuances i JOIN organization_logos l ON l.upload_id = (i.snapshot->>'logoUploadId')::uuid AND l.scanned_at IS NOT NULL
  JOIN file_upload_intents u ON u.id = l.upload_id AND u.state = 'verified' WHERE i.id = p_issuance;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Files in a private conversation between adults
-- ---------------------------------------------------------------------------

CREATE TABLE public.communication_message_files (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  thread_id uuid NOT NULL REFERENCES public.communication_threads(id),
  message_id uuid REFERENCES public.communication_messages(id),
  file_name text NOT NULL,
  scan_provider text,
  scan_reference text,
  scanned_at timestamptz,
  CONSTRAINT communication_message_files_name_check CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 255),
  CONSTRAINT communication_message_files_scan_check CHECK (num_nonnulls(scan_provider, scan_reference, scanned_at) IN (0, 3)),
  CONSTRAINT communication_message_files_sent_check CHECK (message_id IS NULL OR scanned_at IS NOT NULL)
);
COMMENT ON TABLE public.communication_message_files IS 'A file sent in a private conversation between adults';
CREATE INDEX communication_message_files_thread_idx ON public.communication_message_files (thread_id);
CREATE INDEX communication_message_files_message_idx ON public.communication_message_files (message_id);
ALTER TABLE public.communication_message_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.communication_message_files FROM PUBLIC, becomuna_app;

-- Everyone in it is known to be an adult: staff, or a recorded birth date 18
-- years ago. An unknown age is not an adult's.
CREATE FUNCTION becomuna_auth.thread_takes_files(p_thread uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM communication_threads t CROSS JOIN LATERAL (SELECT becomuna_auth.organization_of_ref(t.scope_id) AS id) o
    WHERE t.id = p_thread AND t.thread_kind = 'private' AND t.guardian_child_id IS NULL AND t.guardian_authority_id IS NULL
      AND o.id IS NOT NULL
      AND (SELECT count(*) FROM communication_participants p WHERE p.thread_id = t.id) = 2
      AND NOT EXISTS (SELECT 1 FROM communication_participants p WHERE p.thread_id = t.id AND (
        becomuna_auth.declared_minor(p.person_id)
        OR NOT (becomuna_auth.private_message_adult(o.id, p.person_id)
          OR EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(o.id, p.person_id))))))
$$;

CREATE FUNCTION becomuna_auth.message_files_allowed(p_session uuid, p_digest text, p_thread uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  RETURN becomuna_auth.thread_takes_files(p_thread);
END $$;

CREATE FUNCTION becomuna_auth.reserve_message_file(
  p_session uuid, p_digest text, p_thread uuid, p_upload uuid, p_file_name text, p_type text, p_size integer, p_sha text
) RETURNS SETOF public.file_upload_intents LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_name text := btrim(p_file_name);
  v_organization uuid; v_operation uuid; intent file_upload_intents%ROWTYPE; binding communication_message_files%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  PERFORM 1 FROM communication_threads t WHERE t.id = p_thread FOR UPDATE;
  SELECT x.organization_id, coalesce(d.operation_id,
      (SELECT o.id FROM operations o WHERE o.operator_id = x.organization_id AND o.status = 'active' ORDER BY o.created_at, o.id LIMIT 1))
    INTO v_organization, v_operation
    FROM (SELECT becomuna_auth.organization_of_ref(t.scope_id) AS organization_id, t.scope_id
      FROM communication_threads t WHERE t.id = p_thread AND t.state = 'open') x
    JOIN entity_refs er ON er.id = x.scope_id LEFT JOIN classes c ON c.id = er.class_id LEFT JOIN deployments d ON d.id = c.deployment_id;
  IF v_operation IS NULL OR NOT becomuna_auth.thread_takes_files(p_thread) THEN
    RAISE EXCEPTION 'this conversation takes no files' USING ERRCODE='check_violation';
  END IF;
  IF p_upload IS NULL OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 255 OR v_name ~ '[/\\[:cntrl:]]'
     OR p_type IS NULL OR p_type NOT IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
     OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 26214400 OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'message file is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id = p_upload FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO binding FROM communication_message_files x WHERE x.upload_id = p_upload;
    IF NOT FOUND OR binding.thread_id <> p_thread OR binding.file_name <> v_name OR intent.actor_id <> v_actor
       OR intent.content_type <> p_type OR intent.byte_size <> p_size OR intent.sha256 <> p_sha THEN
      RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN NEXT intent;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM communication_message_files x JOIN file_upload_intents u ON u.id = x.upload_id
      WHERE x.thread_id = p_thread AND x.message_id IS NULL AND u.actor_id = v_actor AND x.created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'too many unsent message files' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO file_upload_intents(id, organization_id, operation_id, actor_id, content_type, byte_size, sha256, expires_at)
  VALUES (p_upload, v_organization, v_operation, v_actor, p_type, p_size, p_sha, clock_timestamp() + interval '15 minutes')
  RETURNING * INTO intent;
  INSERT INTO communication_message_files(upload_id, thread_id, file_name) VALUES (p_upload, p_thread, v_name);
  RETURN NEXT intent;
END $$;

-- One file: for whoever adds it, and once sent for everyone in the
-- conversation, until a moderator hides its message.
CREATE FUNCTION becomuna_auth.read_message_file(p_session uuid, p_digest text, p_thread uuid, p_upload uuid)
RETURNS TABLE (upload_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text,
  state text, expires_at timestamptz, file_name text, scanned_at timestamptz, message_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  RETURN QUERY SELECT u.id, u.organization_id, u.content_type, u.byte_size, u.sha256, u.state, u.expires_at, x.file_name, x.scanned_at, x.message_id
  FROM communication_message_files x JOIN file_upload_intents u ON u.id = x.upload_id
  LEFT JOIN communication_messages m ON m.id = x.message_id
  WHERE x.upload_id = p_upload AND x.thread_id = p_thread AND becomuna_auth.thread_takes_files(p_thread)
    AND CASE WHEN x.message_id IS NULL THEN u.actor_id = becomuna_auth.actor() ELSE m.hidden_at IS NULL END;
END $$;

CREATE FUNCTION becomuna_auth.finish_message_file(
  p_session uuid, p_digest text, p_thread uuid, p_upload uuid, p_provider text, p_reference text, p_sha text
) RETURNS TABLE (upload_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); binding communication_message_files%ROWTYPE;
  intent file_upload_intents%ROWTYPE; stamp timestamptz := clock_timestamp();
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  SELECT x.* INTO binding FROM communication_message_files x WHERE x.upload_id = p_upload AND x.thread_id = p_thread FOR UPDATE;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id = p_upload FOR UPDATE;
  IF binding.upload_id IS NULL OR intent.actor_id IS DISTINCT FROM v_actor OR NOT becomuna_auth.thread_takes_files(p_thread) THEN
    RAISE EXCEPTION 'message file unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF binding.scanned_at IS NULL THEN
    IF NOT (intent.state = 'verified' OR (intent.state = 'pending' AND intent.expires_at > stamp)) OR p_sha IS DISTINCT FROM intent.sha256
       OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
       OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
      RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE='check_violation';
    END IF;
    UPDATE file_upload_intents u SET state = 'verified', verified_at = stamp WHERE u.id = p_upload AND u.state = 'pending';
    UPDATE communication_message_files x SET scan_provider = p_provider, scan_reference = p_reference, scanned_at = stamp WHERE x.upload_id = p_upload;
  END IF;
  RETURN QUERY SELECT p_upload;
END $$;

-- The message and its files are sent together or not at all.
CREATE FUNCTION becomuna_auth.post_message_with_files(
  p_session uuid, p_digest text, p_thread uuid, p_message uuid, p_event uuid, p_body text, p_reply uuid, p_uploads uuid[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_sent boolean; v_message uuid; v_count integer;
BEGIN
  IF p_uploads IS NULL OR cardinality(p_uploads) NOT BETWEEN 1 AND 5
    OR (SELECT count(DISTINCT x) FROM unnest(p_uploads) x) <> cardinality(p_uploads) THEN
    RAISE EXCEPTION 'message files are not valid' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  PERFORM 1 FROM communication_threads t WHERE t.id = p_thread FOR UPDATE;
  IF NOT becomuna_auth.thread_takes_files(p_thread) THEN
    RAISE EXCEPTION 'this conversation takes no files' USING ERRCODE='check_violation';
  END IF;
  v_sent := EXISTS (SELECT 1 FROM communication_messages m WHERE m.id = p_message);
  v_message := becomuna_auth.post_internal_thread_message(p_session, p_digest, p_thread, p_message, p_event, p_body, p_reply);
  IF v_sent THEN
    IF ARRAY(SELECT x.upload_id FROM communication_message_files x WHERE x.message_id = v_message ORDER BY 1)
      IS DISTINCT FROM ARRAY(SELECT x FROM unnest(p_uploads) x ORDER BY 1) THEN
      RAISE EXCEPTION 'message replay mismatch' USING ERRCODE='unique_violation';
    END IF;
    RETURN v_message;
  END IF;
  UPDATE communication_message_files x SET message_id = v_message FROM file_upload_intents u
    WHERE u.id = x.upload_id AND x.upload_id = ANY(p_uploads) AND x.thread_id = p_thread AND x.message_id IS NULL
      AND x.scanned_at IS NOT NULL AND u.actor_id = v_actor;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> cardinality(p_uploads) THEN RAISE EXCEPTION 'message files are not valid' USING ERRCODE='check_violation'; END IF;
  RETURN v_message;
END $$;

-- The files sent in one conversation, newest first.
CREATE FUNCTION becomuna_auth.list_message_files(p_session uuid, p_digest text, p_thread uuid, p_limit integer)
RETURNS TABLE (upload_id uuid, message_id uuid, file_name text, content_type text, byte_size integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  IF NOT becomuna_auth.thread_takes_files(p_thread) THEN RETURN; END IF;
  RETURN QUERY SELECT x.upload_id, m.id, x.file_name, u.content_type, u.byte_size
  FROM communication_message_files x JOIN communication_messages m ON m.id = x.message_id AND m.hidden_at IS NULL
  JOIN file_upload_intents u ON u.id = x.upload_id
  WHERE x.thread_id = p_thread ORDER BY m.sent_at DESC, x.created_at DESC, x.upload_id
  LIMIT greatest(1, least(coalesce(p_limit, 200), 201));
END $$;

-- As 0312, and a file of a conversation stays private too.
CREATE OR REPLACE FUNCTION becomuna_auth.guard_application_document_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.activated_asset_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.application_documents x WHERE x.upload_id = NEW.id
    UNION ALL SELECT 1 FROM public.requirement_recognition_files x WHERE x.upload_id = NEW.id
    UNION ALL SELECT 1 FROM public.communication_message_files x WHERE x.upload_id = NEW.id) THEN
    RAISE EXCEPTION 'application document cannot become a shared asset' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 4. The list of documents
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.office_document_rows(p_group text, p_operation uuid, p_person uuid, p_class uuid)
RETURNS TABLE(
  item_key text, group_code text, source text, title text, file_name text, context text,
  content_type text, byte_size integer, updated_at timestamptz, versions integer,
  document_id uuid, record_id uuid, person_id uuid,
  organization_id uuid, operation_id uuid, deployment_id uuid, class_id uuid, site_id uuid, revision_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid; v_operation uuid;
BEGIN
  IF v_organization IS NULL OR (p_group IS NOT NULL AND p_group <> 'organization') THEN RETURN; END IF;
  -- Certificates and badges, on the page of one person or class only.
  IF p_person IS NOT NULL OR p_class IS NOT NULL THEN
    RETURN QUERY
    WITH award AS MATERIALIZED (
      SELECT i.id, i.person_id, i.issued_at, i.snapshot, v.award_kind, v.award_class_id, d.id AS deployment_id, d.operation_id
      FROM credential_issuances i JOIN credential_versions v ON v.id = i.credential_version_id
        AND v.award_kind IN ('completion_certificate', 'digital_badge')
      LEFT JOIN classes c ON c.id = v.award_class_id
      JOIN deployments d ON d.id = coalesce(v.award_deployment_id, c.deployment_id)
      JOIN operations o ON o.id = d.operation_id AND o.operator_id = v_organization
      WHERE (p_person IS NULL OR i.person_id = p_person) AND (p_class IS NULL OR v.award_class_id = p_class)
        AND (p_operation IS NULL OR d.operation_id = p_operation)
    )
    SELECT 'issued-credential:' || a.id, 'organization', 'issued-credential', a.snapshot->>'title', NULL::text, a.snapshot->>'classTitle',
      CASE a.award_kind WHEN 'digital_badge' THEN 'image/svg+xml' ELSE 'application/pdf' END, NULL::integer, a.issued_at, NULL::integer,
      a.id, a.id, a.person_id, v_organization, a.operation_id, a.deployment_id, a.award_class_id, NULL::uuid, NULL::uuid
    FROM award a WHERE becomuna_auth.staff_may_read_award(a.id) AND becomuna_auth.credential_status(a.id) = 'current';
    RETURN;
  END IF;
  -- Files of the newest import of each course plan, for those who may open
  -- them: catalog authority over the whole organization (0246).
  IF current_setting('becomuna.workspace_organization_wide', true) IS DISTINCT FROM 'true'
    OR NOT becomuna_auth.actor_has_organization_permission(v_organization, 'write_catalog') THEN RETURN; END IF;
  SELECT o.id INTO v_operation FROM operations o WHERE o.operator_id = v_organization AND o.status = 'active'
    AND (p_operation IS NULL OR o.id = p_operation) ORDER BY o.created_at, o.id LIMIT 1;
  IF v_operation IS NULL THEN RETURN; END IF;
  RETURN QUERY
  WITH plan AS MATERIALIZED (
    SELECT DISTINCT ON (i.source_system) i.id, i.report FROM curriculum_imports i
    WHERE i.owner_id = v_organization AND i.format = 'curriculum-plan/v1' AND i.state = 'imported'
    ORDER BY i.source_system, (i.report->>'revision')::integer DESC, i.created_at DESC
  ), loaded AS MATERIALIZED (
    SELECT p.id AS import_id, p.report->'plan'->>'title' AS plan_title, b.created_at, x.value AS item,
      f.id AS upload_id, f.content_type, f.byte_size
    FROM plan p JOIN curriculum_imports b ON b.owner_id = v_organization AND b.format = 'curriculum-content-batch/v1'
      AND b.state = 'imported' AND b.report->>'planImportId' = p.id::text
    CROSS JOIN LATERAL jsonb_array_elements(b.report->'batch'->'assets') x
    JOIN file_upload_intents f ON f.activated_asset_id = (x.value->>'assetId')::uuid
    WHERE f.organization_id = v_organization AND f.state = 'verified' AND f.sha256 = x.value->>'digest'
      AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  )
  SELECT 'course-plan-file:' || l.import_id || ':' || (l.item->>'assetKey'), 'organization', 'course-plan-file',
    coalesce(a.title, l.item->>'assetKey'), NULL::text, l.plan_title, l.content_type, l.byte_size, l.created_at, NULL::integer,
    l.upload_id, l.import_id, NULL::uuid, v_organization, v_operation, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
  FROM loaded l LEFT JOIN LATERAL (
    SELECT e.value->>'title' AS title FROM plan p CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'assets') e
    WHERE p.id = l.import_id AND e.value->>'key' = l.item->>'assetKey' LIMIT 1) a ON true
  WHERE becomuna_auth.knowledge_source_rights_valid(v_organization, (l.item->>'assetId')::uuid, l.item->>'digest',
    (l.item->>'rightsGrantId')::uuid);
END $$;

-- As 0301, with what the office keeps.
CREATE OR REPLACE FUNCTION becomuna_auth.find_documents(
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
    UNION ALL
    SELECT * FROM becomuna_auth.office_document_rows(p_group, p_operation, p_person, p_class)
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

REVOKE ALL ON FUNCTION
  becomuna_auth.course_revision_block(uuid),
  becomuna_auth.staff_may_read_award(uuid),
  becomuna_auth.thread_takes_files(uuid),
  becomuna_auth.office_document_rows(text,uuid,uuid,uuid)
FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION
  becomuna_auth.course_version_outline(uuid),
  becomuna_auth.revise_curriculum(uuid,text,uuid,uuid,uuid,text,jsonb),
  becomuna_auth.staff_award(uuid,text,uuid),
  becomuna_auth.staff_award_files(uuid,text,uuid),
  becomuna_auth.message_files_allowed(uuid,text,uuid),
  becomuna_auth.reserve_message_file(uuid,text,uuid,uuid,text,text,integer,text),
  becomuna_auth.read_message_file(uuid,text,uuid,uuid),
  becomuna_auth.finish_message_file(uuid,text,uuid,uuid,text,text,text),
  becomuna_auth.post_message_with_files(uuid,text,uuid,uuid,uuid,text,uuid,uuid[]),
  becomuna_auth.list_message_files(uuid,text,uuid,integer)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.course_version_outline(uuid),
  becomuna_auth.revise_curriculum(uuid,text,uuid,uuid,uuid,text,jsonb),
  becomuna_auth.staff_award(uuid,text,uuid),
  becomuna_auth.staff_award_files(uuid,text,uuid),
  becomuna_auth.message_files_allowed(uuid,text,uuid),
  becomuna_auth.reserve_message_file(uuid,text,uuid,uuid,text,text,integer,text),
  becomuna_auth.read_message_file(uuid,text,uuid,uuid),
  becomuna_auth.finish_message_file(uuid,text,uuid,uuid,text,text,text),
  becomuna_auth.post_message_with_files(uuid,text,uuid,uuid,uuid,text,uuid,uuid[]),
  becomuna_auth.list_message_files(uuid,text,uuid,integer)
TO becomuna_app;
