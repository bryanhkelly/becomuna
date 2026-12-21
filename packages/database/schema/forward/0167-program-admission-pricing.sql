-- Program configuration, Program Studio steps 6 and 7: admission and pricing.
--
-- WS-PROGRAM-CONFIGURATION. How learners get a place in a program version,
-- how many can join and when registration is open, and what families pay,
-- what they can get back and which funding can pay, set while it is a draft.
--
-- * program_version_settings gains the admission method (direct
--   registration, application review, invitation or a sponsored cohort), the
--   commitment (the full program or drop-in), capacity with an optional
--   waitlist, whether a family may enroll several learners together, the
--   price model (free, tuition, per session, subscription or sponsored) with
--   its amount, currency and billing interval, the refund policy with its
--   terms, and the funding sources families may use. admission and
--   price_model are null until their steps are answered; each step is
--   complete once its answer is set. Guardian consent is not an admission
--   choice: it follows from the audience.
-- * program_version_registration_windows are the periods registration is
--   open, with an optional late registration, at most ten per version.
--
-- Commands: set_program_admission and set_program_pricing, for program
-- authors, only while the version is a draft. Locked blueprint fields refuse
-- other values. Each checks the expected settings revision, replays by
-- command id and is audited. The options, settings and configuration reads
-- gain the new answers and the steps' progress.

-- ---------------------------------------------------------------------------
-- 1. Settings.
-- ---------------------------------------------------------------------------

ALTER TABLE public.program_version_settings
  ADD COLUMN admission text,
  ADD COLUMN commitment text,
  ADD COLUMN capacity integer,
  ADD COLUMN waitlist boolean NOT NULL DEFAULT false,
  ADD COLUMN family_enrollment boolean NOT NULL DEFAULT false,
  ADD COLUMN price_model text,
  ADD COLUMN price_amount numeric(18,6),
  ADD COLUMN currency text,
  ADD COLUMN billing_interval text,
  ADD COLUMN refund_policy text,
  ADD COLUMN refund_terms text,
  ADD COLUMN funding_sources text[] NOT NULL DEFAULT '{}'::text[],
  ADD CONSTRAINT program_version_settings_admission_check
    CHECK ((admission IS NULL OR admission IN ('direct','application','invitation','sponsored_cohort'))
      AND (commitment IS NULL OR commitment IN ('full_program','drop_in'))
      AND (capacity IS NULL OR capacity BETWEEN 1 AND 10000)
      AND (NOT waitlist OR capacity IS NOT NULL)),
  ADD CONSTRAINT program_version_settings_price_check
    CHECK ((price_model IS NULL OR price_model IN ('free','tuition','per_session','subscription','sponsored'))
      AND (price_amount IS NULL) = (price_model IS NULL OR price_model NOT IN ('tuition','per_session','subscription'))
      AND (price_amount IS NULL OR price_amount > 0 AND price_amount <= 1000000)
      AND (currency IS NULL) = (price_amount IS NULL)
      AND (currency IS NULL OR currency ~ '^[A-Z]{3}$')
      AND (billing_interval IS NULL) = (price_model IS DISTINCT FROM 'subscription')
      AND (billing_interval IS NULL OR billing_interval IN ('month','year'))),
  ADD CONSTRAINT program_version_settings_refund_check
    CHECK ((refund_policy IS NULL OR refund_policy IN ('none','full_before_start','prorated','custom'))
      AND (refund_terms IS NULL OR refund_terms = btrim(refund_terms) AND length(refund_terms) BETWEEN 1 AND 1000)
      AND (refund_policy IS DISTINCT FROM 'custom' OR refund_terms IS NOT NULL)),
  ADD CONSTRAINT program_version_settings_funding_check
    CHECK (funding_sources <@ ARRAY['esa','cclc_21st','workforce','childcare_subsidy','scholarship','employer']::text[]);

CREATE TABLE public.program_version_registration_windows (
  id uuid PRIMARY KEY,
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  label text NOT NULL,
  opens_on date NOT NULL,
  closes_on date NOT NULL,
  late_until date,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_registration_windows_program_version_id_position_key UNIQUE (program_version_id, position),
  CONSTRAINT program_version_registration_windows_label_check CHECK (
    label = btrim(label) AND length(label) BETWEEN 1 AND 120),
  CONSTRAINT program_version_registration_windows_span_check CHECK (
    closes_on >= opens_on AND (late_until IS NULL OR late_until > closes_on)),
  CONSTRAINT program_version_registration_windows_position_check CHECK (position BETWEEN 1 AND 10)
);
REVOKE ALL ON public.program_version_registration_windows FROM PUBLIC, becomuna_app;

-- Registration windows of a version that is no longer a draft do not change.
CREATE FUNCTION becomuna_auth.freeze_program_registration_windows()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM program_versions v WHERE v.id = target AND v.state <> 'draft')
     OR (TG_OP = 'UPDATE' AND EXISTS (
       SELECT 1 FROM program_versions v WHERE v.id = OLD.program_version_id AND v.state <> 'draft')) THEN
    RAISE EXCEPTION 'program version registration windows are frozen once the version leaves draft'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.freeze_program_registration_windows() FROM PUBLIC;

CREATE TRIGGER program_version_registration_windows_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_version_registration_windows
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.freeze_program_registration_windows();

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
      {"key":"staff_review","label":"Staff review it"}]'::jsonb,
    'calendarDateKinds', '[
      {"key":"term","label":"Term"},
      {"key":"holiday","label":"Holiday"},
      {"key":"closure","label":"Closure"},
      {"key":"special","label":"Special day"},
      {"key":"makeup","label":"Makeup day"},
      {"key":"orientation","label":"Orientation"},
      {"key":"drop_deadline","label":"Drop deadline"},
      {"key":"completion","label":"Completion"}]'::jsonb,
    'meetingPatterns', '[
      {"key":"weekly","label":"Weekly on set days"},
      {"key":"daily","label":"Every open day"},
      {"key":"intensive","label":"An intensive block"},
      {"key":"one_time","label":"One meeting"},
      {"key":"self_paced","label":"Self-paced, no meetings"}]'::jsonb,
    'weekdays', '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]'::jsonb,
    'deliveryModes', '[
      {"key":"onsite","label":"On site"},
      {"key":"online_live","label":"Online, live"},
      {"key":"self_paced","label":"Online, self-paced"},
      {"key":"blended","label":"Blended"},
      {"key":"facilitated","label":"Facilitated online"}]'::jsonb,
    'admissions', '[
      {"key":"direct","label":"Direct registration","description":"Families register and get a place while places last."},
      {"key":"application","label":"Application","description":"Families apply and staff decide who is admitted."},
      {"key":"invitation","label":"Invitation","description":"Only people you invite can register."},
      {"key":"sponsored_cohort","label":"Sponsored cohort","description":"A partner such as a school or employer enrolls a group."}]'::jsonb,
    'commitments', '[
      {"key":"full_program","label":"The whole program"},
      {"key":"drop_in","label":"Drop-in"}]'::jsonb,
    'priceModels', '[
      {"key":"free","label":"Free","description":"Families pay nothing."},
      {"key":"tuition","label":"Tuition","description":"One price for the whole program."},
      {"key":"per_session","label":"Per session","description":"A price for each session attended."},
      {"key":"subscription","label":"Subscription","description":"A price each month or year."},
      {"key":"sponsored","label":"Sponsored","description":"A sponsor pays; families pay nothing."}]'::jsonb,
    'currencies', '["USD","CAD","EUR","GBP"]'::jsonb,
    'billingIntervals', '[
      {"key":"month","label":"Each month"},
      {"key":"year","label":"Each year"}]'::jsonb,
    'refundPolicies', '[
      {"key":"none","label":"No refunds"},
      {"key":"full_before_start","label":"A full refund before the program starts"},
      {"key":"prorated","label":"A refund for the sessions not yet held"},
      {"key":"custom","label":"Our own terms"}]'::jsonb,
    'fundingSources', '[
      {"key":"esa","label":"Education savings accounts","description":"State ESA and education freedom accounts."},
      {"key":"cclc_21st","label":"21st Century Community Learning Centers","description":"Federal 21st CCLC grants for out-of-school time."},
      {"key":"workforce","label":"Workforce funds","description":"WIOA and other workforce training funds."},
      {"key":"childcare_subsidy","label":"Child care subsidies","description":"State child care assistance."},
      {"key":"scholarship","label":"Scholarships","description":"Scholarships you or a partner award."},
      {"key":"employer","label":"Employers","description":"An employer pays for its people."}]'::jsonb)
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
    'calendar', becomuna_auth.program_calendar_json(s.program_version_id),
    'admission', jsonb_build_object(
      'admission', s.admission, 'commitment', s.commitment, 'capacity', s.capacity,
      'waitlist', s.waitlist, 'familyEnrollment', s.family_enrollment,
      'registrationWindows', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'label', w.label, 'opensOn', w.opens_on, 'closesOn', w.closes_on, 'lateUntil', w.late_until)
          ORDER BY w.position)
        FROM program_version_registration_windows w WHERE w.program_version_id = s.program_version_id), '[]'::jsonb)),
    'pricing', jsonb_build_object(
      'priceModel', s.price_model, 'amount', s.price_amount::text, 'currency', s.currency,
      'billingInterval', s.billing_interval, 'refundPolicy', s.refund_policy,
      'refundTerms', s.refund_terms, 'fundingSources', to_jsonb(s.funding_sources)),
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
      jsonb_build_object('id', 'rules', 'complete', s.attendance_style IS NOT NULL),
      jsonb_build_object('id', 'calendar', 'complete', s.meeting_pattern IS NOT NULL),
      jsonb_build_object('id', 'admission', 'complete', s.admission IS NOT NULL),
      jsonb_build_object('id', 'pricing', 'complete', s.price_model IS NOT NULL)),
    'editable', ver.state = 'draft' AND s.program_version_id IS NOT NULL);
END $fn$;

-- ---------------------------------------------------------------------------
-- 3. Commands.
-- ---------------------------------------------------------------------------

-- Answer the admission step of a draft program version and replace its
-- registration windows. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_admission(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_admission jsonb, p_command uuid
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
    'programVersionId', p_version, 'expectedRevision', p_expected, 'admission', p_admission);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_admission', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF jsonb_typeof(p_admission) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_admission->'admission') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_admission->'commitment') IS DISTINCT FROM 'string'
     OR jsonb_typeof(coalesce(p_admission->'registrationWindows','[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_admission->'registrationWindows','[]'::jsonb)) > 10 THEN
    RAISE EXCEPTION 'program admission is invalid' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = s.blueprint_version_id;
  FOREACH field IN ARRAY ARRAY['admission','commitment','waitlist','familyEnrollment'] LOOP
    IF becomuna_auth.program_field_locked_conflict(fields, field, coalesce(p_admission->field,
         CASE WHEN field IN ('waitlist','familyEnrollment') THEN 'false'::jsonb ELSE 'null'::jsonb END)) THEN
      RAISE EXCEPTION 'blueprint field % is locked', field USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  UPDATE program_version_settings SET
    admission = p_admission->>'admission',
    commitment = p_admission->>'commitment',
    capacity = (p_admission->>'capacity')::integer,
    waitlist = coalesce((p_admission->>'waitlist')::boolean, false),
    family_enrollment = coalesce((p_admission->>'familyEnrollment')::boolean, false),
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  DELETE FROM program_version_registration_windows WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(coalesce(p_admission->'registrationWindows','[]'::jsonb)) LOOP
    ordinal := ordinal + 1;
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program registration window is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO program_version_registration_windows(id, program_version_id, label, opens_on, closes_on,
      late_until, position)
    VALUES (md5(p_version::text || ':registration-window:' || ordinal)::uuid, p_version,
      btrim(coalesce(item->>'label','')), (item->>'opensOn')::date, (item->>'closesOn')::date,
      nullif(item->>'lateUntil','')::date, ordinal);
  END LOOP;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_admission',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_admission(uuid,text,uuid,uuid,integer,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_admission(uuid,text,uuid,uuid,integer,jsonb,uuid) TO becomuna_app;

-- Answer the pricing step of a draft program version. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_pricing(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_pricing jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  fields jsonb;
  field text;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'pricing', p_pricing);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_pricing', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF jsonb_typeof(p_pricing) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_pricing->'priceModel') IS DISTINCT FROM 'string'
     OR jsonb_typeof(coalesce(p_pricing->'fundingSources','[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'program pricing is invalid' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = s.blueprint_version_id;
  FOREACH field IN ARRAY ARRAY['priceModel','refundPolicy','fundingSources'] LOOP
    IF becomuna_auth.program_field_locked_conflict(fields, field, coalesce(p_pricing->field,
         CASE field WHEN 'fundingSources' THEN '[]'::jsonb ELSE 'null'::jsonb END)) THEN
      RAISE EXCEPTION 'blueprint field % is locked', field USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  UPDATE program_version_settings SET
    price_model = p_pricing->>'priceModel',
    price_amount = nullif(p_pricing->>'amount','')::numeric,
    currency = nullif(p_pricing->>'currency',''),
    billing_interval = nullif(p_pricing->>'billingInterval',''),
    refund_policy = nullif(p_pricing->>'refundPolicy',''),
    refund_terms = nullif(btrim(coalesce(p_pricing->>'refundTerms','')),''),
    funding_sources = ARRAY(SELECT jsonb_array_elements_text(coalesce(p_pricing->'fundingSources','[]'::jsonb))),
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_pricing',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_pricing(uuid,text,uuid,uuid,integer,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_pricing(uuid,text,uuid,uuid,integer,jsonb,uuid) TO becomuna_app;
