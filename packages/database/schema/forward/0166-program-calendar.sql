-- Program configuration, Program Studio step 5: calendar.
--
-- WS-PROGRAM-CONFIGURATION. When a program version runs, when its learners
-- meet, how it is delivered and where, set while it is a draft.
--
-- * program_version_settings gains the dated frame (a start date and either
--   an end date or ongoing with a review date), the calendar it follows (its
--   own, or one of the organization's academic years, whose terms and
--   closures it then shows), the meeting pattern (weekly days, daily, an
--   intensive block, one meeting, or self-paced with no meetings), meeting
--   times and time zone, the delivery mode (Becomuna's class delivery modes,
--   with days on site and supervision for blended programs) and the site,
--   which belongs to the organization. meeting_pattern is null until the
--   step is answered; the step is complete once it is set.
-- * program_version_calendar_dates are the terms, closures and key dates the
--   program adds, at most sixty per version. A program that follows an
--   academic year shows that year's terms and its operation's closures and
--   may add its own.
-- * Sessions are not generated here: classes generate them from this
--   calendar and pattern later.
--
-- Read: program_calendar_choices, for program authors: the organization's
-- sites, its operations' academic years and the time zones.
-- Command: set_program_calendar, for program authors, only while the version
-- is a draft. Locked blueprint fields refuse other values. It checks the
-- expected settings revision, replays by command id and is audited. The
-- options, settings and configuration reads gain the new answers and the
-- step's progress.

-- ---------------------------------------------------------------------------
-- 1. Settings.
-- ---------------------------------------------------------------------------

ALTER TABLE public.program_version_settings
  ADD COLUMN starts_on date,
  ADD COLUMN ends_on date,
  ADD COLUMN ongoing boolean NOT NULL DEFAULT false,
  ADD COLUMN review_on date,
  ADD COLUMN calendar_source text,
  ADD COLUMN academic_year_id uuid,
  ADD COLUMN meeting_pattern text,
  ADD COLUMN days_of_week text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN start_time time,
  ADD COLUMN end_time time,
  ADD COLUMN timezone text,
  ADD COLUMN delivery_mode text,
  ADD COLUMN onsite_days_per_week integer,
  ADD COLUMN onsite_supervised boolean NOT NULL DEFAULT false,
  ADD COLUMN site_id uuid,
  ADD CONSTRAINT program_version_settings_academic_year_id_fkey
    FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id),
  ADD CONSTRAINT program_version_settings_site_id_fkey
    FOREIGN KEY (site_id) REFERENCES public.sites(id),
  ADD CONSTRAINT program_version_settings_dates_check
    CHECK ((ends_on IS NULL OR starts_on IS NOT NULL AND ends_on >= starts_on)
      AND (review_on IS NULL OR starts_on IS NOT NULL AND review_on >= starts_on)
      AND NOT (ongoing AND ends_on IS NOT NULL)),
  ADD CONSTRAINT program_version_settings_calendar_source_check
    CHECK ((calendar_source IS NULL OR calendar_source IN ('own','academic_year'))
      AND (academic_year_id IS NULL) = (calendar_source IS DISTINCT FROM 'academic_year')),
  ADD CONSTRAINT program_version_settings_pattern_check
    CHECK (meeting_pattern IS NULL OR meeting_pattern IN ('weekly','daily','intensive','one_time','self_paced')),
  ADD CONSTRAINT program_version_settings_days_check
    CHECK (days_of_week <@ ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday']::text[]),
  ADD CONSTRAINT program_version_settings_times_check
    CHECK ((start_time IS NULL) = (end_time IS NULL) AND (end_time IS NULL OR end_time > start_time)),
  ADD CONSTRAINT program_version_settings_delivery_check
    CHECK ((delivery_mode IS NULL OR delivery_mode IN ('onsite','online_live','self_paced','blended','facilitated'))
      AND (onsite_days_per_week IS NULL OR delivery_mode = 'blended' AND onsite_days_per_week BETWEEN 1 AND 7));

CREATE TABLE public.program_version_calendar_dates (
  id uuid PRIMARY KEY,
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  kind text NOT NULL,
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_calendar_dates_program_version_id_position_key UNIQUE (program_version_id, position),
  CONSTRAINT program_version_calendar_dates_kind_check CHECK (
    kind IN ('term','holiday','closure','special','makeup','orientation','drop_deadline','completion')),
  CONSTRAINT program_version_calendar_dates_name_check CHECK (
    name = btrim(name) AND length(name) BETWEEN 1 AND 120),
  CONSTRAINT program_version_calendar_dates_span_check CHECK (
    (ends_on IS NULL OR ends_on >= starts_on) AND (kind <> 'term' OR ends_on IS NOT NULL)),
  CONSTRAINT program_version_calendar_dates_position_check CHECK (position BETWEEN 1 AND 60)
);
REVOKE ALL ON public.program_version_calendar_dates FROM PUBLIC, becomuna_app;

-- Calendar dates of a version that is no longer a draft do not change.
CREATE FUNCTION becomuna_auth.freeze_program_calendar_dates()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM program_versions v WHERE v.id = target AND v.state <> 'draft')
     OR (TG_OP = 'UPDATE' AND EXISTS (
       SELECT 1 FROM program_versions v WHERE v.id = OLD.program_version_id AND v.state <> 'draft')) THEN
    RAISE EXCEPTION 'program version calendar dates are frozen once the version leaves draft'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.freeze_program_calendar_dates() FROM PUBLIC;

CREATE TRIGGER program_version_calendar_dates_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_version_calendar_dates
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.freeze_program_calendar_dates();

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
      {"key":"facilitated","label":"Facilitated online"}]'::jsonb)
$$;

-- The calendar answers of one version, with the terms and closures that come
-- from the academic year it follows.
CREATE FUNCTION becomuna_auth.program_calendar_json(p_version uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'startsOn', s.starts_on, 'endsOn', s.ends_on, 'ongoing', s.ongoing, 'reviewOn', s.review_on,
    'calendarSource', s.calendar_source, 'academicYearId', s.academic_year_id,
    'dates', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'kind', d.kind, 'name', d.name, 'startsOn', d.starts_on, 'endsOn', d.ends_on) ORDER BY d.position)
      FROM program_version_calendar_dates d WHERE d.program_version_id = s.program_version_id), '[]'::jsonb),
    'adoptedDates', coalesce((
      SELECT jsonb_agg(item ORDER BY item->>'startsOn', item->>'name')
      FROM (
        SELECT jsonb_build_object('kind', 'term', 'name', t.name,
            'startsOn', t.starts_on, 'endsOn', t.ends_on) AS item
        FROM academic_terms t WHERE t.year_id = s.academic_year_id
        UNION ALL
        SELECT jsonb_build_object('kind', CASE c.kind WHEN 'holiday' THEN 'holiday' ELSE 'closure' END,
            'name', c.name, 'startsOn', c.starts_on, 'endsOn', c.ends_on)
        FROM academic_years y JOIN operation_closures c ON c.operation_id = y.operation_id
        WHERE y.id = s.academic_year_id AND c.withdrawn_at IS NULL
          AND c.starts_on <= y.ends_on AND c.ends_on >= y.starts_on) adopted), '[]'::jsonb),
    'pattern', s.meeting_pattern, 'daysOfWeek', to_jsonb(s.days_of_week),
    'startTime', to_char(s.start_time, 'HH24:MI'), 'endTime', to_char(s.end_time, 'HH24:MI'),
    'timezone', s.timezone, 'deliveryMode', s.delivery_mode,
    'onsiteDaysPerWeek', s.onsite_days_per_week, 'onsiteSupervised', s.onsite_supervised,
    'siteId', s.site_id)
  FROM program_version_settings s WHERE s.program_version_id = p_version
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_calendar_json(uuid) FROM PUBLIC;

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
      jsonb_build_object('id', 'calendar', 'complete', s.meeting_pattern IS NOT NULL)),
    'editable', ver.state = 'draft' AND s.program_version_id IS NOT NULL);
END $fn$;

-- The organization's sites and its operations' academic years, for the
-- calendar step, with the time zones a program may use.
CREATE FUNCTION becomuna_auth.program_calendar_choices(
  p_session uuid, p_digest text, p_organization uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  RETURN jsonb_build_object(
    'sites', coalesce((
      SELECT jsonb_agg(jsonb_build_object('siteId', st.id, 'name', st.name, 'kind', st.kind,
          'timezone', st.timezone) ORDER BY st.name, st.id)
      FROM sites st WHERE st.owner_id = p_organization AND st.status IN ('draft','active')), '[]'::jsonb),
    'academicYears', coalesce((
      SELECT jsonb_agg(jsonb_build_object('academicYearId', y.id, 'name', y.name,
          'operationName', o.name, 'startsOn', y.starts_on, 'endsOn', y.ends_on)
          ORDER BY y.starts_on DESC, o.name, y.id)
      FROM academic_years y JOIN operations o ON o.id = y.operation_id
      WHERE o.operator_id = p_organization AND o.status <> 'closed'), '[]'::jsonb),
    'timezones', (
      SELECT jsonb_agg(z.name ORDER BY z.name) FROM pg_timezone_names z
      WHERE z.name ~ '^(Africa|America|Asia|Atlantic|Australia|Europe|Indian|Pacific)/[A-Za-z_]+(/[A-Za-z_]+)?$'));
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.program_calendar_choices(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.program_calendar_choices(uuid,text,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Command.
-- ---------------------------------------------------------------------------

-- Answer the calendar step of a draft program version and replace its
-- calendar dates. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_calendar(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_calendar jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  fields jsonb;
  field text;
  item jsonb;
  ordinal integer := 0;
  v_ongoing boolean;
  v_pattern text;
  v_days text[];
  v_start time;
  v_end time;
  v_delivery text;
  v_source text;
  v_year uuid;
  v_site uuid;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'calendar', p_calendar);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_calendar', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF jsonb_typeof(p_calendar) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_calendar->'startsOn') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_calendar->'pattern') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_calendar->'deliveryMode') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_calendar->'siteId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_calendar->'timezone') IS DISTINCT FROM 'string'
     OR jsonb_typeof(coalesce(p_calendar->'daysOfWeek','[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_calendar->'dates','[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_calendar->'dates','[]'::jsonb)) > 60 THEN
    RAISE EXCEPTION 'program calendar is invalid' USING ERRCODE = 'check_violation';
  END IF;
  v_ongoing := coalesce((p_calendar->>'ongoing')::boolean, false);
  v_pattern := p_calendar->>'pattern';
  v_days := ARRAY(SELECT jsonb_array_elements_text(coalesce(p_calendar->'daysOfWeek','[]'::jsonb)));
  v_start := nullif(p_calendar->>'startTime','')::time;
  v_end := nullif(p_calendar->>'endTime','')::time;
  v_delivery := p_calendar->>'deliveryMode';
  v_source := coalesce(p_calendar->>'calendarSource', 'own');
  v_year := CASE WHEN v_source = 'academic_year' THEN nullif(p_calendar->>'academicYearId','')::uuid END;
  v_site := (p_calendar->>'siteId')::uuid;
  IF v_ongoing AND nullif(p_calendar->>'reviewOn','') IS NULL THEN
    RAISE EXCEPTION 'an ongoing program needs a review date' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT v_ongoing AND nullif(p_calendar->>'endsOn','') IS NULL THEN
    RAISE EXCEPTION 'a program needs an end date unless it is ongoing' USING ERRCODE = 'check_violation';
  END IF;
  IF v_source = 'academic_year' AND NOT EXISTS (
       SELECT 1 FROM academic_years y JOIN operations o ON o.id = y.operation_id
       WHERE y.id = v_year AND o.operator_id = p_organization) THEN
    RAISE EXCEPTION 'the academic year is not one of the organization''s' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sites st WHERE st.id = v_site AND st.owner_id = p_organization) THEN
    RAISE EXCEPTION 'the site is not one of the organization''s' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = p_calendar->>'timezone') THEN
    RAISE EXCEPTION 'the time zone is not known' USING ERRCODE = 'check_violation';
  END IF;
  IF v_pattern = 'self_paced' THEN
    IF v_start IS NOT NULL OR cardinality(v_days) > 0 THEN
      RAISE EXCEPTION 'a self-paced program has no meeting days or times' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF v_start IS NULL OR v_end IS NULL THEN
    RAISE EXCEPTION 'meetings need a start and end time' USING ERRCODE = 'check_violation';
  ELSIF v_pattern = 'weekly' AND cardinality(v_days) = 0 THEN
    RAISE EXCEPTION 'weekly meetings need at least one day' USING ERRCODE = 'check_violation';
  ELSIF v_pattern <> 'weekly' AND cardinality(v_days) > 0 THEN
    RAISE EXCEPTION 'only weekly meetings choose days' USING ERRCODE = 'check_violation';
  END IF;
  IF v_delivery = 'blended' AND nullif(p_calendar->>'onsiteDaysPerWeek','') IS NULL THEN
    RAISE EXCEPTION 'a blended program says how many days are on site' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = s.blueprint_version_id;
  -- Blueprint keys, as the catalog names them: end is fixed or ongoing.
  FOREACH field IN ARRAY ARRAY['end','calendarSource','pattern','delivery','onsiteSupervised'] LOOP
    IF becomuna_auth.program_field_locked_conflict(fields, field, CASE field
         WHEN 'end' THEN to_jsonb(CASE WHEN v_ongoing THEN 'ongoing' ELSE 'fixed' END)
         WHEN 'calendarSource' THEN to_jsonb(v_source)
         WHEN 'pattern' THEN to_jsonb(v_pattern)
         WHEN 'delivery' THEN to_jsonb(v_delivery)
         ELSE to_jsonb(coalesce((p_calendar->>'onsiteSupervised')::boolean, false)) END) THEN
      RAISE EXCEPTION 'blueprint field % is locked', field USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  UPDATE program_version_settings SET
    starts_on = (p_calendar->>'startsOn')::date,
    ends_on = CASE WHEN v_ongoing THEN NULL ELSE (p_calendar->>'endsOn')::date END,
    ongoing = v_ongoing,
    review_on = CASE WHEN v_ongoing THEN (p_calendar->>'reviewOn')::date END,
    calendar_source = v_source,
    academic_year_id = v_year,
    meeting_pattern = v_pattern,
    days_of_week = v_days,
    start_time = v_start,
    end_time = v_end,
    timezone = p_calendar->>'timezone',
    delivery_mode = v_delivery,
    onsite_days_per_week = CASE WHEN v_delivery = 'blended'
      THEN (p_calendar->>'onsiteDaysPerWeek')::integer END,
    onsite_supervised = coalesce((p_calendar->>'onsiteSupervised')::boolean, false),
    site_id = v_site,
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  DELETE FROM program_version_calendar_dates WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(coalesce(p_calendar->'dates','[]'::jsonb)) LOOP
    ordinal := ordinal + 1;
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program calendar date is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO program_version_calendar_dates(id, program_version_id, kind, name, starts_on, ends_on, position)
    VALUES (md5(p_version::text || ':calendar-date:' || ordinal)::uuid, p_version,
      item->>'kind', btrim(coalesce(item->>'name','')), (item->>'startsOn')::date,
      nullif(item->>'endsOn','')::date, ordinal);
  END LOOP;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_calendar',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_calendar(uuid,text,uuid,uuid,integer,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_calendar(uuid,text,uuid,uuid,integer,jsonb,uuid) TO becomuna_app;
