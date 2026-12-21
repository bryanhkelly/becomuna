-- Program configuration, Phase 1: audience, credentials and blueprints.
--
-- WS-PROGRAM-CONFIGURATION (docs/development/intake/program-configuration).
-- A program is described by independent settings, never by a preset name.
--
-- * program_audience_bands() and program_credential_types() are the platform
--   catalogs: fixed age and grade bands for minors and adults, and the credit
--   and certificate types with the details each requires. Networks cannot
--   override band thresholds in this release.
-- * program_blueprints and program_blueprint_versions hold the starting
--   catalog. A blueprint version's settings say, field by field, whether a
--   value is defaulted (pre-filled, changeable), locked (not changeable) or
--   open (the admin must answer it). A blueprint with no owner belongs to the
--   platform catalog. Blueprints only fill defaults: their values are copied
--   into the program version, which records the blueprint version it started
--   from.
-- * program_version_settings is the typed settings record of one program
--   version: who it serves (minors, adults or both), the selected bands or a
--   custom age range, when age is measured, family participation, whether
--   age exceptions are allowed, and the answers to "awards credit?" and
--   "awards a certificate?". The age range is derived from the bands. The
--   answers are null until given and must agree with the credential rows.
-- * program_version_credentials are the credit and certificate types a
--   program version awards, each with the details its type requires: an
--   issuer for credit, badges and diplomas; units for high school, college
--   and dual credit; contact hours for continuing education units (10 hours
--   is one CEU); a certifying body, exam name or completion rule.
--
-- Enforcement on every path, for program versions that have settings:
-- * A pending or active class enrollment needs a recorded birth date and an
--   age, on the measured date, inside the selected bands or custom range.
-- * Credit and audit enrollment need a program that awards credit.
-- * A class's age designation may narrow its program's audience, never
--   widen it.
-- Programs made before this migration (by publish_offering) have no settings
-- and keep today's rules.
--
-- Commands: create_configured_program, set_program_audience and
-- set_program_outcomes, for people who manage the organization or write its
-- catalog, only while the program version is a draft. Locked blueprint
-- fields refuse other values. Each command checks the expected settings
-- revision, replays by command id and is audited. Reads:
-- program_configuration_options, list_program_blueprints and
-- get_program_configuration.

-- ---------------------------------------------------------------------------
-- 1. Platform catalogs.
-- ---------------------------------------------------------------------------

-- Bands are inclusive age ranges; a null maxAge has no upper bound. Grade
-- bands admit the ages usually found in those grades, a year either side.
CREATE FUNCTION becomuna_auth.program_audience_bands()
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_agg(jsonb_build_object(
    'key',b.key,'audience',b.audience,'basis',b.basis,'label',b.label,
    'minAge',b.min_age,'maxAge',b.max_age) ORDER BY b.ord)
  FROM (VALUES
    (1,'grade_pre_k','minors','grade','Pre-K',3,5),
    (2,'grade_k_2','minors','grade','Grades K-2',4,9),
    (3,'grade_3_5','minors','grade','Grades 3-5',7,12),
    (4,'grade_6_8','minors','grade','Grades 6-8',10,15),
    (5,'grade_9_12','minors','grade','Grades 9-12',13,19),
    (6,'age_0_4','minors','age','Ages 0-4',0,4),
    (7,'age_5_7','minors','age','Ages 5-7',5,7),
    (8,'age_8_10','minors','age','Ages 8-10',8,10),
    (9,'age_11_13','minors','age','Ages 11-13',11,13),
    (10,'age_14_17','minors','age','Ages 14-17',14,17),
    (11,'adult_early','adults',NULL,'Early adults (18-24)',18,24),
    (12,'adult_core','adults',NULL,'Adults (25-54)',25,54),
    (13,'adult_older','adults',NULL,'Older adults (55-64)',55,64),
    (14,'adult_senior','adults',NULL,'Senior adults (65+)',65,NULL)
  ) AS b(ord,key,audience,basis,label,min_age,max_age)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_audience_bands() FROM PUBLIC;

-- Continuing education units count as credit (owner decision 2026-12-20).
CREATE FUNCTION becomuna_auth.program_credential_types()
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_agg(jsonb_build_object(
    'key',t.key,'outcome',t.outcome,'label',t.label,
    'requiresIssuer',t.issuer,'requiresUnits',t.units,
    'requiresContactHours',t.hours,'requiresCertifyingBody',t.body,
    'requiresExamName',t.exam,'requiresCompletionRule',t.rule,
    'requiresCredit',t.needs_credit) ORDER BY t.ord)
  FROM (VALUES
    (1,'high_school','credit','High school credit',true,true,false,false,false,false,false),
    (2,'college','credit','College credit',true,true,false,false,false,false,false),
    (3,'dual_credit','credit','Dual credit',true,true,false,false,false,false,false),
    (4,'ceu','credit','Continuing education units',true,false,true,false,false,false,false),
    (5,'completion_certificate','certificate','Completion certificate',false,false,false,false,false,true,false),
    (6,'participation_certificate','certificate','Participation certificate',false,false,false,false,false,true,false),
    (7,'industry_certification_prep','certificate','Industry certification preparation',false,false,false,true,false,false,false),
    (8,'badge','certificate','Badge or micro-credential',true,false,false,false,false,true,false),
    (9,'diploma','certificate','Diploma',true,false,false,false,false,false,true),
    (10,'equivalency_exam_prep','certificate','Equivalency exam preparation',false,false,false,false,true,false,false)
  ) AS t(ord,key,outcome,label,issuer,units,hours,body,exam,rule,needs_credit)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_credential_types() FROM PUBLIC;

-- Internal: the derived inclusive age range of a band selection and custom
-- range. Null when nothing is selected.
CREATE FUNCTION becomuna_auth.program_audience_range(
  p_minor_bands text[], p_adult_bands text[], p_custom_min integer, p_custom_max integer,
  OUT min_age integer, OUT max_age integer, OUT open_ended boolean
)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH ranges AS (
    SELECT (b->>'minAge')::integer AS lo, (b->>'maxAge')::integer AS hi
    FROM jsonb_array_elements(becomuna_auth.program_audience_bands()) b
    WHERE b->>'key' = ANY (coalesce(p_minor_bands,'{}'::text[]) || coalesce(p_adult_bands,'{}'::text[]))
    UNION ALL
    SELECT p_custom_min, p_custom_max WHERE p_custom_min IS NOT NULL
  )
  SELECT min(lo), max(hi), bool_or(hi IS NULL) FROM ranges
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_audience_range(text[],text[],integer,integer) FROM PUBLIC;

-- Internal: whether an age falls inside a band selection or custom range.
CREATE FUNCTION becomuna_auth.program_age_selected(
  p_age integer, p_minor_bands text[], p_adult_bands text[], p_custom_min integer, p_custom_max integer
) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(becomuna_auth.program_audience_bands()) b
    WHERE b->>'key' = ANY (coalesce(p_minor_bands,'{}'::text[]) || coalesce(p_adult_bands,'{}'::text[]))
      AND p_age >= (b->>'minAge')::integer
      AND (b->>'maxAge' IS NULL OR p_age <= (b->>'maxAge')::integer)
  ) OR (p_custom_min IS NOT NULL AND p_age >= p_custom_min
        AND (p_custom_max IS NULL OR p_age <= p_custom_max))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_age_selected(integer,text[],text[],integer,integer) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. Tables.
-- ---------------------------------------------------------------------------

CREATE TABLE public.program_blueprints (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  owner_id uuid REFERENCES public.organizations(id),
  code text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  CONSTRAINT program_blueprints_code_check CHECK (code ~ '^[a-z][a-z0-9_]{1,62}$'),
  CONSTRAINT program_blueprints_title_check CHECK (title = btrim(title) AND length(title) BETWEEN 1 AND 120),
  CONSTRAINT program_blueprints_summary_check CHECK (summary = btrim(summary) AND length(summary) BETWEEN 1 AND 300)
);
CREATE UNIQUE INDEX program_blueprints_platform_code_key
  ON public.program_blueprints(code) WHERE owner_id IS NULL;
CREATE UNIQUE INDEX program_blueprints_owner_code_key
  ON public.program_blueprints(owner_id, code) WHERE owner_id IS NOT NULL;
REVOKE ALL ON public.program_blueprints FROM PUBLIC, becomuna_app;

CREATE TABLE public.program_blueprint_versions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  blueprint_id uuid NOT NULL REFERENCES public.program_blueprints(id),
  revision integer NOT NULL,
  state text NOT NULL,
  settings jsonb NOT NULL,
  published_at timestamptz,
  CONSTRAINT program_blueprint_versions_blueprint_id_revision_key UNIQUE (blueprint_id, revision),
  CONSTRAINT program_blueprint_versions_state_check CHECK (state IN ('draft','published','retired')),
  CONSTRAINT program_blueprint_versions_revision_check CHECK (revision >= 1),
  CONSTRAINT program_blueprint_versions_settings_check CHECK (jsonb_typeof(settings) = 'object'),
  CONSTRAINT program_blueprint_versions_published_check CHECK (state = 'draft' OR published_at IS NOT NULL)
);
REVOKE ALL ON public.program_blueprint_versions FROM PUBLIC, becomuna_app;

CREATE TABLE public.program_version_settings (
  program_version_id uuid PRIMARY KEY REFERENCES public.program_versions(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  schema_version integer NOT NULL DEFAULT 1,
  blueprint_version_id uuid REFERENCES public.program_blueprint_versions(id),
  audience text NOT NULL,
  minor_basis text,
  minor_bands text[] NOT NULL DEFAULT '{}'::text[],
  adult_bands text[] NOT NULL DEFAULT '{}'::text[],
  custom_min_age integer,
  custom_max_age integer,
  min_age integer NOT NULL,
  max_age integer,
  age_measured_on text NOT NULL DEFAULT 'program_start',
  age_cutoff_date date,
  family_participation text NOT NULL DEFAULT 'none',
  age_exceptions_allowed boolean NOT NULL DEFAULT false,
  is_credit boolean,
  is_certificate boolean,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT program_version_settings_schema_check CHECK (schema_version = 1),
  CONSTRAINT program_version_settings_audience_check CHECK (audience IN ('minors','adults','both')),
  CONSTRAINT program_version_settings_minor_basis_check CHECK (
    (audience = 'adults' AND minor_basis IS NULL AND cardinality(minor_bands) = 0)
    OR (audience IN ('minors','both') AND minor_basis IN ('grade','age'))),
  CONSTRAINT program_version_settings_adult_bands_check CHECK (audience <> 'minors' OR cardinality(adult_bands) = 0),
  CONSTRAINT program_version_settings_custom_check CHECK (
    (custom_min_age IS NULL AND custom_max_age IS NULL)
    OR (custom_min_age BETWEEN 0 AND 120 AND (custom_max_age IS NULL OR custom_max_age BETWEEN custom_min_age AND 120))),
  CONSTRAINT program_version_settings_custom_audience_check CHECK (
    custom_min_age IS NULL
    OR (audience = 'minors' AND custom_max_age IS NOT NULL AND custom_max_age <= 17)
    OR (audience = 'adults' AND custom_min_age >= 18)
    OR audience = 'both'),
  CONSTRAINT program_version_settings_range_check CHECK (min_age >= 0 AND (max_age IS NULL OR max_age >= min_age)),
  CONSTRAINT program_version_settings_measured_check CHECK (
    (age_measured_on IN ('program_start','enrollment_date') AND age_cutoff_date IS NULL)
    OR (age_measured_on = 'cutoff_date' AND age_cutoff_date IS NOT NULL)),
  CONSTRAINT program_version_settings_family_check CHECK (family_participation IN ('none','guardian_may_attend','guardian_must_attend')),
  CONSTRAINT program_version_settings_answers_check CHECK ((is_credit IS NULL) = (is_certificate IS NULL)),
  CONSTRAINT program_version_settings_revision_check CHECK (revision >= 1)
);
REVOKE ALL ON public.program_version_settings FROM PUBLIC, becomuna_app;

CREATE TABLE public.program_version_credentials (
  id uuid PRIMARY KEY,
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  outcome text NOT NULL,
  credential_type text NOT NULL,
  issuer_organization_id uuid REFERENCES public.organizations(id),
  issuer_name text,
  unit_type text,
  unit_amount numeric(18,6),
  contact_hours numeric(18,6),
  certifying_body text,
  exam_name text,
  completion_rule text,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_credentials_program_version_id_credential_type_key UNIQUE (program_version_id, credential_type),
  CONSTRAINT program_version_credentials_type_check CHECK (
    (outcome = 'credit' AND credential_type IN ('high_school','college','dual_credit','ceu'))
    OR (outcome = 'certificate' AND credential_type IN ('completion_certificate','participation_certificate',
      'industry_certification_prep','badge','diploma','equivalency_exam_prep'))),
  CONSTRAINT program_version_credentials_issuer_check CHECK (
    credential_type NOT IN ('high_school','college','dual_credit','ceu','badge','diploma')
    OR issuer_organization_id IS NOT NULL OR issuer_name IS NOT NULL),
  CONSTRAINT program_version_credentials_issuer_name_check CHECK (
    issuer_name IS NULL OR (issuer_name = btrim(issuer_name) AND length(issuer_name) BETWEEN 1 AND 200)),
  CONSTRAINT program_version_credentials_units_check CHECK (
    (credential_type IN ('high_school','college','dual_credit')
      AND unit_type IN ('carnegie_unit','semester_hour','quarter_hour') AND unit_amount > 0 AND contact_hours IS NULL)
    OR (credential_type = 'ceu' AND unit_type = 'ceu' AND contact_hours > 0 AND contact_hours <= 10000
      AND unit_amount = round(contact_hours / 10, 2))
    OR (credential_type NOT IN ('high_school','college','dual_credit','ceu')
      AND unit_type IS NULL AND unit_amount IS NULL AND contact_hours IS NULL)),
  CONSTRAINT program_version_credentials_unit_amount_check CHECK (unit_amount IS NULL OR unit_amount <= 1000),
  CONSTRAINT program_version_credentials_body_check CHECK (
    (credential_type = 'industry_certification_prep') = (certifying_body IS NOT NULL)
    AND (certifying_body IS NULL OR (certifying_body = btrim(certifying_body) AND length(certifying_body) BETWEEN 1 AND 200))),
  CONSTRAINT program_version_credentials_exam_check CHECK (
    (credential_type = 'equivalency_exam_prep') = (exam_name IS NOT NULL)
    AND (exam_name IS NULL OR (exam_name = btrim(exam_name) AND length(exam_name) BETWEEN 1 AND 200))),
  CONSTRAINT program_version_credentials_rule_check CHECK (
    (credential_type IN ('completion_certificate','participation_certificate','badge')) = (completion_rule IS NOT NULL)
    AND (completion_rule IS NULL OR (completion_rule = btrim(completion_rule) AND length(completion_rule) BETWEEN 1 AND 500))),
  CONSTRAINT program_version_credentials_position_check CHECK (position BETWEEN 1 AND 20)
);
REVOKE ALL ON public.program_version_credentials FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Settings integrity.
-- ---------------------------------------------------------------------------

-- Bands must exist and belong to the audience and basis; the age range is
-- derived from them. Settings of a version that is no longer a draft do not
-- change.
CREATE FUNCTION becomuna_auth.derive_program_version_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  bands jsonb := becomuna_auth.program_audience_bands();
  range_row record;
BEGIN
  IF TG_OP = 'UPDATE' AND EXISTS (
    SELECT 1 FROM program_versions v WHERE v.id = OLD.program_version_id AND v.state <> 'draft'
  ) THEN
    RAISE EXCEPTION 'program version settings are frozen once the version leaves draft'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.program_version_id IS DISTINCT FROM coalesce(OLD.program_version_id, NEW.program_version_id) THEN
    RAISE EXCEPTION 'program version settings cannot move' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(NEW.minor_bands) k
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(bands) b
      WHERE b->>'key' = k AND b->>'audience' = 'minors' AND b->>'basis' = NEW.minor_basis)
  ) OR EXISTS (
    SELECT 1 FROM unnest(NEW.adult_bands) k
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(bands) b WHERE b->>'key' = k AND b->>'audience' = 'adults')
  ) OR cardinality(NEW.minor_bands) <> (SELECT count(DISTINCT k) FROM unnest(NEW.minor_bands) k)
    OR cardinality(NEW.adult_bands) <> (SELECT count(DISTINCT k) FROM unnest(NEW.adult_bands) k) THEN
    RAISE EXCEPTION 'program audience bands are invalid' USING ERRCODE = 'check_violation';
  END IF;
  -- Each audience needs at least one band, unless a custom range covers it.
  IF NEW.custom_min_age IS NULL AND (
       (NEW.audience IN ('minors','both') AND cardinality(NEW.minor_bands) = 0)
    OR (NEW.audience IN ('adults','both') AND cardinality(NEW.adult_bands) = 0)) THEN
    RAISE EXCEPTION 'program audience needs at least one band' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO range_row FROM becomuna_auth.program_audience_range(
    NEW.minor_bands, NEW.adult_bands, NEW.custom_min_age, NEW.custom_max_age);
  NEW.min_age := range_row.min_age;
  NEW.max_age := CASE WHEN range_row.open_ended THEN NULL ELSE range_row.max_age END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.derive_program_version_settings() FROM PUBLIC;

CREATE TRIGGER program_version_settings_derive
  BEFORE INSERT OR UPDATE ON public.program_version_settings
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.derive_program_version_settings();

-- The credit and certificate answers agree with the credential rows at
-- commit: a yes needs at least one type of its kind, a no or an unanswered
-- question has none, and a diploma needs credit. Credentials of a version
-- that is no longer a draft do not change.
CREATE FUNCTION becomuna_auth.check_program_version_outcomes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  target uuid;
  s program_version_settings%ROWTYPE;
  credits integer;
  certificates integer;
BEGIN
  IF TG_TABLE_NAME = 'program_version_credentials' THEN
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
    IF EXISTS (SELECT 1 FROM program_versions v WHERE v.id = target AND v.state <> 'draft') THEN
      RAISE EXCEPTION 'program version credentials are frozen once the version leaves draft'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    target := NEW.program_version_id;
  END IF;
  SELECT * INTO s FROM program_version_settings WHERE program_version_id = target;
  IF s.program_version_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT count(*) FILTER (WHERE outcome = 'credit'), count(*) FILTER (WHERE outcome = 'certificate')
    INTO credits, certificates
  FROM program_version_credentials WHERE program_version_id = target;
  IF (coalesce(s.is_credit, false) <> (credits > 0))
     OR (coalesce(s.is_certificate, false) <> (certificates > 0))
     OR (s.is_credit IS NOT TRUE AND EXISTS (
       SELECT 1 FROM program_version_credentials
       WHERE program_version_id = target AND credential_type = 'diploma')) THEN
    RAISE EXCEPTION 'program credit and certificate answers do not match the credentials'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.check_program_version_outcomes() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER program_version_settings_outcomes
  AFTER INSERT OR UPDATE ON public.program_version_settings
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.check_program_version_outcomes();

CREATE CONSTRAINT TRIGGER program_version_credentials_outcomes
  AFTER INSERT OR UPDATE OR DELETE ON public.program_version_credentials
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.check_program_version_outcomes();

-- ---------------------------------------------------------------------------
-- 4. Enrollment and class enforcement.
-- ---------------------------------------------------------------------------

-- Internal: the settings that govern a class, through its deployment's
-- offering version. Null for programs without settings.
CREATE FUNCTION becomuna_auth.class_program_settings(p_class uuid)
RETURNS public.program_version_settings
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.* FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN program_version_settings s ON s.program_version_id = ov.program_version_id
  WHERE c.id = p_class
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_program_settings(uuid) FROM PUBLIC;

-- Internal: a learner's eligibility for a program's audience at an instant,
-- on the operator organization's local date (UTC when it has none):
-- 'eligible', 'birth_date_required' or 'ineligible'.
CREATE FUNCTION becomuna_auth.program_age_eligibility(
  p_settings public.program_version_settings, p_person uuid, p_operation uuid,
  p_class_start timestamptz, p_enrolled_at timestamptz
) RETURNS text LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE zone text; as_of date; birth date; age_years integer;
BEGIN
  SELECT o.settings_timezone INTO zone
  FROM operations op JOIN organizations o ON o.id = op.operator_id
  WHERE op.id = p_operation;
  as_of := CASE p_settings.age_measured_on
    WHEN 'cutoff_date' THEN p_settings.age_cutoff_date
    WHEN 'enrollment_date' THEN (p_enrolled_at AT TIME ZONE coalesce(zone, 'UTC'))::date
    ELSE (greatest(p_enrolled_at, coalesce(p_class_start, p_enrolled_at)) AT TIME ZONE coalesce(zone, 'UTC'))::date
  END;
  SELECT pop.birth_date INTO birth FROM person_operation_profiles pop
  WHERE pop.person_id = p_person AND pop.operation_id = p_operation;
  IF birth IS NULL OR birth > as_of THEN
    RETURN 'birth_date_required';
  END IF;
  age_years := extract(year FROM age(as_of, birth))::integer;
  IF becomuna_auth.program_age_selected(age_years, p_settings.minor_bands, p_settings.adult_bands,
       p_settings.custom_min_age, p_settings.custom_max_age) THEN
    RETURN 'eligible';
  END IF;
  RETURN 'ineligible';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.program_age_eligibility(public.program_version_settings,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;

-- Every enrollment path: a pending or active class enrollment in a class of
-- a configured program satisfies its audience and credit answers when it is
-- placed, moved to another class or changes credit mode.
CREATE FUNCTION becomuna_auth.enforce_program_audience()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s program_version_settings%ROWTYPE; cls classes%ROWTYPE; verdict text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.state IN ('pending', 'active')
     AND OLD.class_id = NEW.class_id AND OLD.credit_mode = NEW.credit_mode THEN
    RETURN NEW;
  END IF;
  s := becomuna_auth.class_program_settings(NEW.class_id);
  IF s.program_version_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.credit_mode IN ('credit', 'audit') AND s.is_credit IS NOT TRUE THEN
    RAISE EXCEPTION 'program does not award credit' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO cls FROM classes WHERE id = NEW.class_id;
  verdict := becomuna_auth.program_age_eligibility(s, NEW.person_id, NEW.operation_id, cls.starts_at, NEW.starts_at);
  IF verdict = 'birth_date_required' THEN
    RAISE EXCEPTION 'program audience requires a recorded birth date' USING ERRCODE = 'check_violation';
  ELSIF verdict = 'ineligible' THEN
    RAISE EXCEPTION 'learner is not eligible for the program audience' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_program_audience() FROM PUBLIC;

CREATE TRIGGER class_enrollments_program_audience
  BEFORE INSERT OR UPDATE OF state, class_id, credit_mode ON public.class_enrollments
  FOR EACH ROW
  WHEN (NEW.state IN ('pending', 'active'))
  EXECUTE FUNCTION becomuna_auth.enforce_program_audience();

-- A class designation may narrow its program's audience, never widen it.
CREATE FUNCTION becomuna_auth.enforce_class_program_audience()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s program_version_settings%ROWTYPE;
BEGIN
  IF NEW.age_classification IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT st.* INTO s FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN program_version_settings st ON st.program_version_id = ov.program_version_id
  WHERE d.id = NEW.deployment_id;
  IF s.program_version_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF (s.audience = 'adults' AND NEW.age_classification <> 'adult_only')
     OR (s.audience = 'minors' AND NEW.age_classification <> 'minor_only') THEN
    RAISE EXCEPTION 'class age designation would widen the program audience'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_class_program_audience() FROM PUBLIC;

CREATE TRIGGER classes_program_audience
  BEFORE INSERT OR UPDATE OF age_classification, deployment_id ON public.classes
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enforce_class_program_audience();

-- ---------------------------------------------------------------------------
-- 5. Starting catalog.
-- ---------------------------------------------------------------------------

-- Field kinds: defaulted (pre-filled, changeable), locked (not changeable)
-- and open (the admin answers). Fields a blueprint leaves out are open.
-- Settings for later phases (admission, end) are recorded now and applied
-- when those phases land.
DO $catalog$
DECLARE
  item record;
  blueprint uuid;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    (1,'community_workshop','Community workshop','A short, open workshop for adults.',
      '{"audience":{"kind":"defaulted","value":"adults"},"adultBands":{"kind":"defaulted","value":["adult_early","adult_core","adult_older","adult_senior"]},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":false},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (2,'structured_learning_series','Structured learning series','A sequence of adult sessions with a completion certificate.',
      '{"audience":{"kind":"defaulted","value":"adults"},"adultBands":{"kind":"defaulted","value":["adult_early","adult_core","adult_older","adult_senior"]},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":true},"credentialTypes":{"kind":"defaulted","value":["completion_certificate"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (3,'certificate_program','Certificate program','An adult certificate program, optionally with continuing education units.',
      '{"audience":{"kind":"defaulted","value":"adults"},"adultBands":{"kind":"defaulted","value":["adult_early","adult_core"]},"isCredit":{"kind":"open"},"isCertificate":{"kind":"defaulted","value":true},"credentialTypes":{"kind":"defaulted","value":["completion_certificate"]},"end":{"kind":"open"},"admission":{"kind":"defaulted","value":"application"}}'),
    (4,'youth_enrichment','Youth enrichment','Enrichment for children and teens, without credit.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBands":{"kind":"open"},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":false},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (5,'academic_program','Academic program','A credit-bearing program for students by grade.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBasis":{"kind":"defaulted","value":"grade"},"minorBands":{"kind":"open"},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":false},"credentialTypes":{"kind":"defaulted","value":["high_school"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (6,'summer_camp','Summer camp','A summer program for children and teens.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBands":{"kind":"open"},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":false},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (7,'summer_academic_session','Summer academic session','A credit-bearing summer session for middle and high school students.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBasis":{"kind":"defaulted","value":"grade"},"minorBands":{"kind":"defaulted","value":["grade_6_8","grade_9_12"]},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":false},"credentialTypes":{"kind":"defaulted","value":["high_school"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (8,'after_school_enrichment','After-school enrichment','Enrichment after the school day, often on the district calendar.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBands":{"kind":"open"},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":false},"end":{"kind":"defaulted","value":"fixed"},"calendarSource":{"kind":"defaulted","value":"district"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (9,'full_school','Full school','A full-time school that awards credit and a diploma.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBasis":{"kind":"defaulted","value":"grade"},"minorBands":{"kind":"open"},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":true},"credentialTypes":{"kind":"defaulted","value":["high_school","diploma"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (10,'microschool','Microschool','A small, credit-bearing school community.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBasis":{"kind":"defaulted","value":"grade"},"minorBands":{"kind":"open"},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":false},"credentialTypes":{"kind":"defaulted","value":["high_school"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (11,'homeschool_community','Homeschool community','A community for homeschooling families, with optional credit.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBands":{"kind":"open"},"isCredit":{"kind":"open"},"isCertificate":{"kind":"defaulted","value":false},"end":{"kind":"open"},"admission":{"kind":"defaulted","value":"invitation"}}'),
    (12,'high_school_extension','High school extension','Credit-bearing courses that extend a high school program.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBasis":{"kind":"defaulted","value":"grade"},"minorBands":{"kind":"defaulted","value":["grade_9_12"]},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":false},"credentialTypes":{"kind":"defaulted","value":["high_school"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (13,'hybrid_program','Hybrid program','A program that mixes in-person and online learning.',
      '{"audience":{"kind":"open"},"isCredit":{"kind":"open"},"isCertificate":{"kind":"defaulted","value":false},"delivery":{"kind":"defaulted","value":"blended"},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (14,'older_adult_enrichment','Older and senior adult enrichment','Ongoing enrichment for older and senior adults.',
      '{"audience":{"kind":"defaulted","value":"adults"},"adultBands":{"kind":"defaulted","value":["adult_older","adult_senior"]},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":false},"end":{"kind":"defaulted","value":"ongoing"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (15,'retirement_readiness','Retirement readiness','Planning for retirement, with a completion certificate.',
      '{"audience":{"kind":"defaulted","value":"adults"},"adultBands":{"kind":"defaulted","value":["adult_older"]},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":true},"credentialTypes":{"kind":"defaulted","value":["completion_certificate"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (16,'adult_continuing_education','Adult continuing education','Continuing education units and a completion certificate for adults.',
      '{"audience":{"kind":"defaulted","value":"adults"},"adultBands":{"kind":"defaulted","value":["adult_early","adult_core","adult_older","adult_senior"]},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":true},"credentialTypes":{"kind":"defaulted","value":["ceu","completion_certificate"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"direct"}}'),
    (17,'workforce_certificate','Workforce certificate','Preparation for an industry certification, for adults and older teens.',
      '{"audience":{"kind":"defaulted","value":"both"},"minorBasis":{"kind":"defaulted","value":"age"},"minorBands":{"kind":"defaulted","value":["age_14_17"]},"adultBands":{"kind":"defaulted","value":["adult_early","adult_core","adult_older","adult_senior"]},"ageExceptionsAllowed":{"kind":"defaulted","value":true},"isCredit":{"kind":"defaulted","value":false},"isCertificate":{"kind":"defaulted","value":true},"credentialTypes":{"kind":"defaulted","value":["industry_certification_prep"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}'),
    (18,'dual_credit','Dual credit','College courses that also earn high school credit.',
      '{"audience":{"kind":"defaulted","value":"minors"},"minorBasis":{"kind":"defaulted","value":"grade"},"minorBands":{"kind":"defaulted","value":["grade_9_12"]},"isCredit":{"kind":"defaulted","value":true},"isCertificate":{"kind":"defaulted","value":false},"credentialTypes":{"kind":"defaulted","value":["dual_credit"]},"end":{"kind":"defaulted","value":"fixed"},"admission":{"kind":"defaulted","value":"application"}}')
  ) AS t(position, code, title, summary, settings)
  LOOP
    blueprint := md5('becomuna:program-blueprint:' || item.code)::uuid;
    INSERT INTO program_blueprints(id, owner_id, code, title, summary, position)
    VALUES (blueprint, NULL, item.code, item.title, item.summary, item.position)
    ON CONFLICT DO NOTHING;
    INSERT INTO program_blueprint_versions(id, blueprint_id, revision, state, settings, published_at)
    VALUES (md5('becomuna:program-blueprint:' || item.code || ':1')::uuid,
      blueprint, 1, 'published', jsonb_build_object('fields', item.settings::jsonb), clock_timestamp())
    ON CONFLICT DO NOTHING;
  END LOOP;
END
$catalog$;

-- ---------------------------------------------------------------------------
-- 6. Authority and reads.
-- ---------------------------------------------------------------------------

-- Internal: an authenticated actor who may author the organization's
-- programs, inside the organization workspace when one is selected.
CREATE FUNCTION becomuna_auth.require_program_author(p_session uuid, p_digest text, p_organization uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  IF NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization AND o.status = 'active')
     OR NOT (becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
       OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog')) THEN
    RAISE EXCEPTION 'program organization not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN actor_id;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.require_program_author(uuid,text,uuid) FROM PUBLIC, becomuna_app;

-- Definer rights: the band and credential catalogs it reads are not granted
-- to the application role on their own.
CREATE FUNCTION becomuna_auth.program_configuration_options()
RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'bands', becomuna_auth.program_audience_bands(),
    'credentialTypes', becomuna_auth.program_credential_types(),
    'unitTypes', '["carnegie_unit","semester_hour","quarter_hour"]'::jsonb,
    'ageMeasuredOn', '["program_start","cutoff_date","enrollment_date"]'::jsonb,
    'familyParticipation', '["none","guardian_may_attend","guardian_must_attend"]'::jsonb)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_configuration_options() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.program_configuration_options() TO becomuna_app;

-- The published blueprints an organization may start from: the platform
-- catalog and its own, each at its latest published version.
CREATE FUNCTION becomuna_auth.list_program_blueprints(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE(blueprint_id uuid, blueprint_version_id uuid, code text, title text, summary text,
  revision integer, owner_id uuid, settings jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  RETURN QUERY
  SELECT b.id, v.id, b.code, b.title, b.summary, v.revision, b.owner_id, v.settings
  FROM program_blueprints b
  JOIN LATERAL (
    SELECT * FROM program_blueprint_versions pv
    WHERE pv.blueprint_id = b.id AND pv.state = 'published'
    ORDER BY pv.revision DESC LIMIT 1
  ) v ON true
  WHERE b.owner_id IS NULL OR b.owner_id = p_organization
  ORDER BY b.owner_id NULLS FIRST, b.position, b.code;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.list_program_blueprints(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_program_blueprints(uuid,text,uuid) TO becomuna_app;

-- Internal: a program version's settings and credentials as the API returns them.
CREATE FUNCTION becomuna_auth.program_settings_json(p_version uuid)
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
    'updatedAt', s.updated_at)
  FROM program_version_settings s WHERE s.program_version_id = p_version
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_settings_json(uuid) FROM PUBLIC;

-- One program's configuration: its latest version, settings, blueprint and
-- the progress of the first studio steps. A program of another organization
-- reads as nothing.
CREATE FUNCTION becomuna_auth.get_program_configuration(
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
      jsonb_build_object('id', 'outcomes', 'complete', s.is_credit IS NOT NULL)),
    'editable', ver.state = 'draft' AND s.program_version_id IS NOT NULL);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.get_program_configuration(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_program_configuration(uuid,text,uuid,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 7. Commands.
-- ---------------------------------------------------------------------------

-- Internal: whether a value differs from a locked blueprint field.
CREATE FUNCTION becomuna_auth.program_field_locked_conflict(p_fields jsonb, p_field text, p_value jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(p_fields->p_field->>'kind' = 'locked'
    AND (p_fields->p_field->'value') IS DISTINCT FROM p_value, false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_field_locked_conflict(jsonb,text,jsonb) FROM PUBLIC;

-- Internal: refuse audience values that a locked blueprint field forbids.
CREATE FUNCTION becomuna_auth.check_program_audience_locks(p_blueprint_version uuid, p_audience jsonb)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE fields jsonb; field text;
BEGIN
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = p_blueprint_version;
  IF fields IS NULL THEN
    RETURN;
  END IF;
  FOREACH field IN ARRAY ARRAY['audience','minorBasis','minorBands','adultBands','customMinAge',
      'customMaxAge','ageMeasuredOn','ageCutoffDate','familyParticipation','ageExceptionsAllowed'] LOOP
    IF becomuna_auth.program_field_locked_conflict(fields, field, p_audience->field) THEN
      RAISE EXCEPTION 'blueprint field % is locked', field USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.check_program_audience_locks(uuid,jsonb) FROM PUBLIC;

-- Internal: refuse an audience that is not an object with band arrays.
CREATE FUNCTION becomuna_auth.check_program_audience_shape(p_audience jsonb)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF jsonb_typeof(p_audience) IS DISTINCT FROM 'object'
     OR jsonb_typeof(coalesce(p_audience->'minorBands','[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_audience->'adultBands','[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'program audience is invalid' USING ERRCODE = 'check_violation';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.check_program_audience_shape(jsonb) FROM PUBLIC;

-- Internal: write the audience columns of a settings row from the API shape.
CREATE FUNCTION becomuna_auth.apply_program_audience(p_version uuid, p_audience jsonb, p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.check_program_audience_shape(p_audience);
  UPDATE program_version_settings SET
    audience = p_audience->>'audience',
    minor_basis = p_audience->>'minorBasis',
    minor_bands = ARRAY(SELECT jsonb_array_elements_text(coalesce(p_audience->'minorBands','[]'::jsonb))),
    adult_bands = ARRAY(SELECT jsonb_array_elements_text(coalesce(p_audience->'adultBands','[]'::jsonb))),
    custom_min_age = (p_audience->>'customMinAge')::integer,
    custom_max_age = (p_audience->>'customMaxAge')::integer,
    age_measured_on = coalesce(p_audience->>'ageMeasuredOn','program_start'),
    age_cutoff_date = (p_audience->>'ageCutoffDate')::date,
    family_participation = coalesce(p_audience->>'familyParticipation','none'),
    age_exceptions_allowed = coalesce((p_audience->>'ageExceptionsAllowed')::boolean,false),
    updated_at = clock_timestamp(), updated_by = p_actor
  WHERE program_version_id = p_version;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.apply_program_audience(uuid,jsonb,uuid) FROM PUBLIC;

-- Create a draft program from a blueprint version (or blank) with its
-- audience. The title, description and audience are required; credit and
-- certificate answers follow with set_program_outcomes. Replays by command id.
CREATE FUNCTION becomuna_auth.create_configured_program(
  p_session uuid, p_digest text, p_organization uuid, p_program uuid, p_version uuid,
  p_blueprint_version uuid, p_title text, p_description text, p_audience jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  next_title text := btrim(coalesce(p_title,''));
  next_description text := btrim(coalesce(p_description,''));
  request_data jsonb;
  bp program_blueprints%ROWTYPE;
BEGIN
  request_data := jsonb_build_object('organizationId', p_organization, 'programId', p_program,
    'programVersionId', p_version, 'blueprintVersionId', p_blueprint_version,
    'title', next_title, 'description', next_description, 'audience', p_audience);
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'create_configured_program', request_data);
    RETURN becomuna_auth.get_program_configuration(p_session, p_digest, p_organization, p_program);
  END IF;
  IF length(next_title) NOT BETWEEN 1 AND 120 OR length(next_description) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'program title or description is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_blueprint_version IS NOT NULL THEN
    SELECT b.* INTO bp FROM program_blueprint_versions v JOIN program_blueprints b ON b.id = v.blueprint_id
    WHERE v.id = p_blueprint_version AND v.state = 'published'
      AND (b.owner_id IS NULL OR b.owner_id = p_organization);
    IF bp.id IS NULL THEN
      RAISE EXCEPTION 'program blueprint is not available' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM becomuna_auth.check_program_audience_locks(p_blueprint_version, p_audience);
  END IF;
  IF EXISTS (SELECT 1 FROM programs WHERE id = p_program)
     OR EXISTS (SELECT 1 FROM program_versions WHERE id = p_version) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO programs(id, publisher_id, title, status) VALUES (p_program, p_organization, next_title, 'draft');
  INSERT INTO program_versions(id, program_id, revision, description, configuration, state)
  VALUES (p_version, p_program, 1, next_description,
    jsonb_build_object('schemaVersion', 1, 'creditEligible', false), 'draft');
  PERFORM becomuna_auth.check_program_audience_shape(p_audience);
  -- min_age is derived by the settings trigger; 0 is only a placeholder.
  INSERT INTO program_version_settings(program_version_id, organization_id, blueprint_version_id,
    audience, minor_basis, minor_bands, adult_bands, custom_min_age, custom_max_age, min_age,
    age_measured_on, age_cutoff_date, family_participation, age_exceptions_allowed,
    created_by, updated_by)
  VALUES (p_version, p_organization, p_blueprint_version,
    p_audience->>'audience', p_audience->>'minorBasis',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(p_audience->'minorBands','[]'::jsonb))),
    ARRAY(SELECT jsonb_array_elements_text(coalesce(p_audience->'adultBands','[]'::jsonb))),
    (p_audience->>'customMinAge')::integer, (p_audience->>'customMaxAge')::integer, 0,
    coalesce(p_audience->>'ageMeasuredOn','program_start'), (p_audience->>'ageCutoffDate')::date,
    coalesce(p_audience->>'familyParticipation','none'),
    coalesce((p_audience->>'ageExceptionsAllowed')::boolean,false), actor_id, actor_id);
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'create_configured_program',
    request_data, jsonb_build_object('programId', p_program, 'programVersionId', p_version));
  RETURN becomuna_auth.get_program_configuration(p_session, p_digest, p_organization, p_program);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.create_configured_program(uuid,text,uuid,uuid,uuid,uuid,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_configured_program(uuid,text,uuid,uuid,uuid,uuid,text,text,jsonb,uuid) TO becomuna_app;

-- Internal: lock a draft program version's settings for a change at the
-- expected revision. Raises when the version is not the organization's,
-- is no longer a draft or has moved on.
CREATE FUNCTION becomuna_auth.lock_program_settings_for_change(
  p_organization uuid, p_version uuid, p_expected integer
) RETURNS public.program_version_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s program_version_settings%ROWTYPE; ver program_versions%ROWTYPE;
BEGIN
  SELECT st.* INTO s FROM program_version_settings st
  WHERE st.program_version_id = p_version AND st.organization_id = p_organization FOR UPDATE;
  IF s.program_version_id IS NULL THEN
    RAISE EXCEPTION 'program version unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO ver FROM program_versions WHERE id = p_version;
  IF ver.state <> 'draft' THEN
    RAISE EXCEPTION 'program version is not a draft' USING ERRCODE = 'check_violation';
  END IF;
  IF p_expected IS NULL OR s.revision <> p_expected THEN
    RAISE EXCEPTION 'program settings revision conflict' USING ERRCODE = '40001';
  END IF;
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.lock_program_settings_for_change(uuid,uuid,integer) FROM PUBLIC;

-- Change a draft program version's audience. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_audience(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid,
  p_expected integer, p_audience jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'audience', p_audience);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_audience', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  PERFORM becomuna_auth.check_program_audience_locks(s.blueprint_version_id, p_audience);
  PERFORM becomuna_auth.apply_program_audience(p_version, p_audience, actor_id);
  UPDATE program_version_settings SET revision = revision + 1 WHERE program_version_id = p_version;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_audience',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_audience(uuid,text,uuid,uuid,integer,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_audience(uuid,text,uuid,uuid,integer,jsonb,uuid) TO becomuna_app;

-- Answer "awards credit?" and "awards a certificate?" for a draft program
-- version and replace its credentials. Each yes needs at least one type of
-- its kind; the database refuses missing details. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_outcomes(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_is_credit boolean, p_is_certificate boolean, p_credentials jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  fields jsonb;
  item jsonb;
  kind jsonb;
  ordinal integer := 0;
  hours numeric;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'isCredit', p_is_credit,
    'isCertificate', p_is_certificate, 'credentials', p_credentials);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_outcomes', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF p_is_credit IS NULL OR p_is_certificate IS NULL
     OR jsonb_typeof(p_credentials) IS DISTINCT FROM 'array' OR jsonb_array_length(p_credentials) > 20 THEN
    RAISE EXCEPTION 'program outcomes are invalid' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = s.blueprint_version_id;
  IF becomuna_auth.program_field_locked_conflict(fields, 'isCredit', to_jsonb(p_is_credit))
     OR becomuna_auth.program_field_locked_conflict(fields, 'isCertificate', to_jsonb(p_is_certificate))
     OR becomuna_auth.program_field_locked_conflict(fields, 'credentialTypes',
       coalesce((SELECT jsonb_agg(c->'type') FROM jsonb_array_elements(p_credentials) c), '[]'::jsonb)) THEN
    RAISE EXCEPTION 'blueprint outcome fields are locked' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM program_version_credentials WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(p_credentials) LOOP
    ordinal := ordinal + 1;
    SELECT t INTO kind FROM jsonb_array_elements(becomuna_auth.program_credential_types()) t
    WHERE t->>'key' = item->>'type';
    IF kind IS NULL OR jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program credential type is invalid' USING ERRCODE = 'check_violation';
    END IF;
    IF item->>'issuerOrganizationId' IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM organizations o WHERE o.id = (item->>'issuerOrganizationId')::uuid) THEN
      RAISE EXCEPTION 'program credential issuer is unknown' USING ERRCODE = 'check_violation';
    END IF;
    hours := nullif(item->>'contactHours','')::numeric;
    INSERT INTO program_version_credentials(id, program_version_id, outcome, credential_type,
      issuer_organization_id, issuer_name, unit_type, unit_amount, contact_hours,
      certifying_body, exam_name, completion_rule, position)
    VALUES (
      md5(p_version::text || ':credential:' || (item->>'type'))::uuid, p_version,
      kind->>'outcome', item->>'type',
      (item->>'issuerOrganizationId')::uuid, nullif(btrim(item->>'issuerName'),''),
      CASE WHEN item->>'type' = 'ceu' THEN 'ceu' ELSE item->>'unitType' END,
      CASE WHEN item->>'type' = 'ceu' THEN round(hours / 10, 2) ELSE nullif(item->>'unitAmount','')::numeric END,
      hours, nullif(btrim(item->>'certifyingBody'),''), nullif(btrim(item->>'examName'),''),
      nullif(btrim(item->>'completionRule'),''), ordinal);
  END LOOP;
  UPDATE program_version_settings SET is_credit = p_is_credit, is_certificate = p_is_certificate,
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  UPDATE program_versions SET configuration = configuration || jsonb_build_object('creditEligible', p_is_credit)
  WHERE id = p_version;
  -- Check the answers against the rows now, so the caller gets the error
  -- rather than a failure at commit.
  SET CONSTRAINTS program_version_settings_outcomes, program_version_credentials_outcomes IMMEDIATE;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_outcomes',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_outcomes(uuid,text,uuid,uuid,integer,boolean,boolean,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_outcomes(uuid,text,uuid,uuid,integer,boolean,boolean,jsonb,uuid) TO becomuna_app;
