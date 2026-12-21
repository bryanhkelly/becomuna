-- Program configuration, Program Studio step 4: rules.
--
-- WS-PROGRAM-CONFIGURATION. A program version's attendance, completion,
-- eligibility and staffing answers, set while it is a draft.
--
-- * program_version_settings gains how attendance is taken (each session, or
--   daily sign-in and sign-out), what finishing needs (a minimum share of
--   sessions attended, a minimum number of hours, an assessment), the
--   learners each adult may supervise, and whether curriculum must be
--   approved before classes start. attendance_style is null until the step
--   is answered; the step is complete once it is set.
-- * program_version_eligibility_rules are the conditions beyond age that a
--   learner must meet, such as residency or a prerequisite, each with how it
--   is checked. At most ten per version.
-- * Requirements that follow from these answers and the others (staff
--   screening for minors, approved curriculum for credit) are not decided
--   here: they are derived at Review.
--
-- Command: set_program_rules, for program authors, only while the version
-- is a draft. Locked blueprint fields refuse other values. It checks the
-- expected settings revision, replays by command id and is audited. The
-- options, settings and configuration reads gain the new answers and the
-- step's progress.

-- ---------------------------------------------------------------------------
-- 1. Settings.
-- ---------------------------------------------------------------------------

ALTER TABLE public.program_version_settings
  ADD COLUMN attendance_style text,
  ADD COLUMN minimum_attendance_percent integer,
  ADD COLUMN minimum_seat_hours numeric(18,6),
  ADD COLUMN assessment_required boolean NOT NULL DEFAULT false,
  ADD COLUMN learners_per_adult integer,
  ADD COLUMN curriculum_approval_required boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT program_version_settings_attendance_check
    CHECK (attendance_style IS NULL OR attendance_style IN ('per_session','daily_sign_in_out')),
  ADD CONSTRAINT program_version_settings_attendance_percent_check
    CHECK (minimum_attendance_percent IS NULL OR minimum_attendance_percent BETWEEN 1 AND 100),
  ADD CONSTRAINT program_version_settings_seat_hours_check
    CHECK (minimum_seat_hours IS NULL OR (minimum_seat_hours > 0 AND minimum_seat_hours <= 10000)),
  ADD CONSTRAINT program_version_settings_ratio_check
    CHECK (learners_per_adult IS NULL OR learners_per_adult BETWEEN 1 AND 100);

CREATE TABLE public.program_version_eligibility_rules (
  id uuid PRIMARY KEY,
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  kind text NOT NULL,
  description text NOT NULL,
  verification text NOT NULL,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_eligibility_rules_program_version_id_position_key UNIQUE (program_version_id, position),
  CONSTRAINT program_version_eligibility_rules_kind_check CHECK (
    kind IN ('residency','membership','prerequisite','placement','school_status','income')),
  CONSTRAINT program_version_eligibility_rules_description_check CHECK (
    description = btrim(description) AND length(description) BETWEEN 1 AND 500),
  CONSTRAINT program_version_eligibility_rules_verification_check CHECK (
    verification IN ('self_attested','document','staff_review')),
  CONSTRAINT program_version_eligibility_rules_position_check CHECK (position BETWEEN 1 AND 10)
);
REVOKE ALL ON public.program_version_eligibility_rules FROM PUBLIC, becomuna_app;

-- Eligibility rules of a version that is no longer a draft do not change.
CREATE FUNCTION becomuna_auth.freeze_program_eligibility_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM program_versions v WHERE v.id = target AND v.state <> 'draft')
     OR (TG_OP = 'UPDATE' AND EXISTS (
       SELECT 1 FROM program_versions v WHERE v.id = OLD.program_version_id AND v.state <> 'draft')) THEN
    RAISE EXCEPTION 'program version eligibility rules are frozen once the version leaves draft'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.freeze_program_eligibility_rules() FROM PUBLIC;

CREATE TRIGGER program_version_eligibility_rules_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_version_eligibility_rules
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.freeze_program_eligibility_rules();

-- ---------------------------------------------------------------------------
-- 2. Reads.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.program_configuration_options()
RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'bands', becomuna_auth.program_audience_bands(),
    'credentialTypes', becomuna_auth.program_credential_types(),
    'unitTypes', '["carnegie_unit","semester_hour","quarter_hour"]'::jsonb,
    'ageMeasuredOn', '["program_start","cutoff_date","enrollment_date"]'::jsonb,
    'familyParticipation', '["none","guardian_may_attend","guardian_must_attend"]'::jsonb,
    'attendanceStyles', '["per_session","daily_sign_in_out"]'::jsonb,
    'eligibilityKinds', '[
      {"key":"residency","label":"Where they live"},
      {"key":"membership","label":"Membership"},
      {"key":"prerequisite","label":"A prerequisite"},
      {"key":"placement","label":"A placement result"},
      {"key":"school_status","label":"School enrollment"},
      {"key":"income","label":"Household income"}]'::jsonb,
    'eligibilityVerifications', '[
      {"key":"self_attested","label":"The family or learner confirms it"},
      {"key":"document","label":"A document is uploaded"},
      {"key":"staff_review","label":"Staff review it"}]'::jsonb)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.program_settings_json(p_version uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'programVersionId', s.program_version_id,
    'revision', s.revision,
    'blueprintVersionId', s.blueprint_version_id,
    'audience', jsonb_build_object(
      'audience', s.audience, 'minorBasis', s.minor_basis,
      'minorBands', to_jsonb(s.minor_bands), 'adultBands', to_jsonb(s.adult_bands),
      'customMinAge', s.custom_min_age, 'customMaxAge', s.custom_max_age,
      'minAge', s.min_age, 'maxAge', s.max_age,
      'ageMeasuredOn', s.age_measured_on, 'ageCutoffDate', s.age_cutoff_date,
      'familyParticipation', s.family_participation,
      'ageExceptionsAllowed', s.age_exceptions_allowed),
    'outcomes', jsonb_build_object(
      'isCredit', s.is_credit, 'isCertificate', s.is_certificate,
      'credentials', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'type', c.credential_type, 'outcome', c.outcome,
          'issuerOrganizationId', c.issuer_organization_id, 'issuerName', c.issuer_name,
          'unitType', c.unit_type, 'unitAmount', c.unit_amount::text,
          'contactHours', c.contact_hours::text, 'certifyingBody', c.certifying_body,
          'examName', c.exam_name, 'completionRule', c.completion_rule) ORDER BY c.position)
        FROM program_version_credentials c WHERE c.program_version_id = s.program_version_id), '[]'::jsonb)),
    'rules', jsonb_build_object(
      'attendanceStyle', s.attendance_style,
      'minimumAttendancePercent', s.minimum_attendance_percent,
      'minimumSeatHours', s.minimum_seat_hours::text,
      'assessmentRequired', s.assessment_required,
      'learnersPerAdult', s.learners_per_adult,
      'curriculumApprovalRequired', s.curriculum_approval_required,
      'eligibility', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'kind', e.kind, 'description', e.description, 'verification', e.verification) ORDER BY e.position)
        FROM program_version_eligibility_rules e WHERE e.program_version_id = s.program_version_id), '[]'::jsonb)),
    'updatedAt', s.updated_at)
  FROM program_version_settings s WHERE s.program_version_id = p_version
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.get_program_configuration(
  p_session uuid, p_digest text, p_organization uuid, p_program uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  prog programs%ROWTYPE;
  ver program_versions%ROWTYPE;
  s program_version_settings%ROWTYPE;
  blueprint jsonb;
BEGIN
  PERFORM becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  SELECT * INTO prog FROM programs p WHERE p.id = p_program AND p.publisher_id = p_organization;
  IF prog.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO ver FROM program_versions v WHERE v.program_id = prog.id ORDER BY v.revision DESC LIMIT 1;
  SELECT * INTO s FROM program_version_settings st WHERE st.program_version_id = ver.id;
  SELECT jsonb_build_object('blueprintId', b.id, 'blueprintVersionId', bv.id, 'code', b.code,
      'title', b.title, 'revision', bv.revision, 'fields', bv.settings->'fields')
    INTO blueprint
  FROM program_blueprint_versions bv JOIN program_blueprints b ON b.id = bv.blueprint_id
  WHERE bv.id = s.blueprint_version_id;
  RETURN jsonb_build_object(
    'programId', prog.id, 'organizationId', prog.publisher_id, 'title', prog.title,
    'status', prog.status, 'programVersionId', ver.id, 'versionRevision', ver.revision,
    'versionState', ver.state, 'description', ver.description,
    'configured', s.program_version_id IS NOT NULL,
    'blueprint', blueprint,
    'settings', becomuna_auth.program_settings_json(ver.id),
    'steps', jsonb_build_array(
      jsonb_build_object('id', 'start', 'complete', s.program_version_id IS NOT NULL),
      jsonb_build_object('id', 'audience', 'complete', s.program_version_id IS NOT NULL),
      jsonb_build_object('id', 'outcomes', 'complete', s.is_credit IS NOT NULL),
      jsonb_build_object('id', 'rules', 'complete', s.attendance_style IS NOT NULL)),
    'editable', ver.state = 'draft' AND s.program_version_id IS NOT NULL);
END $fn$;

-- ---------------------------------------------------------------------------
-- 3. Command.
-- ---------------------------------------------------------------------------

-- Answer the rules step of a draft program version and replace its
-- eligibility rules. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_rules(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_rules jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  fields jsonb;
  field text;
  item jsonb;
  ordinal integer := 0;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'rules', p_rules);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_rules', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF jsonb_typeof(p_rules) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_rules->'attendanceStyle') IS DISTINCT FROM 'string'
     OR jsonb_typeof(coalesce(p_rules->'eligibility','[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_rules->'eligibility','[]'::jsonb)) > 10 THEN
    RAISE EXCEPTION 'program rules are invalid' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = s.blueprint_version_id;
  FOREACH field IN ARRAY ARRAY['attendanceStyle','minimumAttendancePercent','minimumSeatHours',
      'assessmentRequired','learnersPerAdult','curriculumApprovalRequired'] LOOP
    IF becomuna_auth.program_field_locked_conflict(fields, field, coalesce(p_rules->field, 'null'::jsonb)) THEN
      RAISE EXCEPTION 'blueprint field % is locked', field USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  IF becomuna_auth.program_field_locked_conflict(fields, 'eligibility',
       coalesce(p_rules->'eligibility', '[]'::jsonb)) THEN
    RAISE EXCEPTION 'blueprint field eligibility is locked' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE program_version_settings SET
    attendance_style = p_rules->>'attendanceStyle',
    minimum_attendance_percent = (p_rules->>'minimumAttendancePercent')::integer,
    minimum_seat_hours = nullif(p_rules->>'minimumSeatHours','')::numeric,
    assessment_required = coalesce((p_rules->>'assessmentRequired')::boolean, false),
    learners_per_adult = (p_rules->>'learnersPerAdult')::integer,
    curriculum_approval_required = coalesce((p_rules->>'curriculumApprovalRequired')::boolean, false),
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  DELETE FROM program_version_eligibility_rules WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(coalesce(p_rules->'eligibility','[]'::jsonb)) LOOP
    ordinal := ordinal + 1;
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program eligibility rule is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO program_version_eligibility_rules(id, program_version_id, kind, description, verification, position)
    VALUES (md5(p_version::text || ':eligibility:' || ordinal)::uuid, p_version,
      item->>'kind', btrim(coalesce(item->>'description','')), item->>'verification', ordinal);
  END LOOP;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_rules',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_rules(uuid,text,uuid,uuid,integer,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_rules(uuid,text,uuid,uuid,integer,jsonb,uuid) TO becomuna_app;
