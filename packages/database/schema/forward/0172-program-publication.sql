-- Program configuration, Program Studio steps 8 to 10: the program page,
-- the review and publication.
--
-- WS-PROGRAM-CONFIGURATION. The program's public page is written here; its
-- facts (dates, ages, price, place) are not typed again but come from the
-- other steps' answers. The review then shows what follows from those
-- answers: what the organization must do, what families must provide and
-- what families will see and acknowledge, each with its reason, and the
-- author confirms it.
--
-- * program_version_settings gains the page's headline, summary and
--   highlights, an optional jurisdiction whose published requirements the
--   review adds, and the review's confirmation: who confirmed which
--   settings revision. Any later change raises the revision, so the review
--   is complete only while reviewed_revision equals revision.
-- * program_version_page_sections (at most eight) and
--   program_version_page_questions (at most twelve) are the page's sections
--   and the questions families ask, frozen once the version leaves draft.
--
-- Reads: program_review_json derives the obligations and the page's claims
-- that need evidence; get_program_review adds the jurisdictions to choose
-- from. Commands: set_program_page and confirm_program_review, for program
-- authors, only while the version is a draft, with the expected settings
-- revision, replay by command id and an audit receipt. The settings and
-- configuration reads gain the page, the review and the steps' progress.
--
-- Publication is three separate actions. publish_configured_program turns a
-- reviewed draft into a published version, makes the program active and
-- creates the available offering families register through; it needs the
-- review confirmed for the current answers. set_program_registration opens
-- or closes registration and set_program_page_live puts the page live or
-- takes it down, each recorded in program_version_releases with who changed
-- it and when. public_program_page reads a live page and its facts. Classes
-- still open their own registration windows within their operations; the
-- program's open registration is the organization's statement that
-- families may register.

-- ---------------------------------------------------------------------------
-- 1. Settings.
-- ---------------------------------------------------------------------------

ALTER TABLE public.program_version_settings
  ADD COLUMN page_headline text,
  ADD COLUMN page_summary text,
  ADD COLUMN page_highlights text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN jurisdiction_id uuid,
  ADD COLUMN reviewed_revision integer,
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN reviewed_by uuid,
  ADD CONSTRAINT program_version_settings_jurisdiction_id_fkey
    FOREIGN KEY (jurisdiction_id) REFERENCES public.jurisdictions(id),
  ADD CONSTRAINT program_version_settings_reviewed_by_fkey
    FOREIGN KEY (reviewed_by) REFERENCES public.persons(id),
  ADD CONSTRAINT program_version_settings_page_check
    CHECK ((page_headline IS NULL OR (page_headline = btrim(page_headline) AND length(page_headline) BETWEEN 1 AND 120))
      AND (page_summary IS NULL OR (page_summary = btrim(page_summary) AND length(page_summary) BETWEEN 1 AND 400))
      AND (page_summary IS NULL) = (page_headline IS NULL)
      AND cardinality(page_highlights) <= 6
      AND (cardinality(page_highlights) = 0 OR page_headline IS NOT NULL)),
  ADD CONSTRAINT program_version_settings_review_check
    CHECK ((reviewed_revision IS NULL) = (reviewed_at IS NULL)
      AND (reviewed_revision IS NULL) = (reviewed_by IS NULL)
      AND (reviewed_revision IS NULL OR reviewed_revision BETWEEN 1 AND revision));

-- Highlights are short, trimmed lines.
CREATE FUNCTION becomuna_auth.check_program_page_highlights()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(NEW.page_highlights) h
             WHERE h IS NULL OR h <> btrim(h) OR length(h) NOT BETWEEN 1 AND 120) THEN
    RAISE EXCEPTION 'program page highlights are invalid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.check_program_page_highlights() FROM PUBLIC;

CREATE TRIGGER program_version_settings_page_highlights
  BEFORE INSERT OR UPDATE OF page_highlights ON public.program_version_settings
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.check_program_page_highlights();

CREATE TABLE public.program_version_page_sections (
  id uuid PRIMARY KEY,
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  heading text NOT NULL,
  body text NOT NULL,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_page_sections_program_version_id_position_key UNIQUE (program_version_id, position),
  CONSTRAINT program_version_page_sections_text_check CHECK (
    heading = btrim(heading) AND length(heading) BETWEEN 1 AND 120
    AND body = btrim(body) AND length(body) BETWEEN 1 AND 4000),
  CONSTRAINT program_version_page_sections_position_check CHECK (position BETWEEN 1 AND 8)
);
REVOKE ALL ON public.program_version_page_sections FROM PUBLIC, becomuna_app;

CREATE TABLE public.program_version_page_questions (
  id uuid PRIMARY KEY,
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  question text NOT NULL,
  answer text NOT NULL,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_page_questions_program_version_id_position_key UNIQUE (program_version_id, position),
  CONSTRAINT program_version_page_questions_text_check CHECK (
    question = btrim(question) AND length(question) BETWEEN 1 AND 200
    AND answer = btrim(answer) AND length(answer) BETWEEN 1 AND 2000),
  CONSTRAINT program_version_page_questions_position_check CHECK (position BETWEEN 1 AND 12)
);
REVOKE ALL ON public.program_version_page_questions FROM PUBLIC, becomuna_app;

-- The page of a version that is no longer a draft does not change.
CREATE FUNCTION becomuna_auth.freeze_program_page_parts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM program_versions v WHERE v.id = target AND v.state <> 'draft')
     OR (TG_OP = 'UPDATE' AND EXISTS (
       SELECT 1 FROM program_versions v WHERE v.id = OLD.program_version_id AND v.state <> 'draft')) THEN
    RAISE EXCEPTION 'program version page is frozen once the version leaves draft'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.freeze_program_page_parts() FROM PUBLIC;

CREATE TRIGGER program_version_page_sections_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_version_page_sections
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.freeze_program_page_parts();
CREATE TRIGGER program_version_page_questions_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_version_page_questions
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.freeze_program_page_parts();

-- A published version's release: the offering families register through,
-- whether registration is open and whether its page is live. One row per
-- published configured version; each change raises its revision.
CREATE TABLE public.program_version_releases (
  program_version_id uuid PRIMARY KEY REFERENCES public.program_versions(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  offering_id uuid NOT NULL UNIQUE REFERENCES public.offerings(id),
  offering_version_id uuid NOT NULL UNIQUE REFERENCES public.offering_versions(id),
  published_at timestamptz NOT NULL,
  published_by uuid NOT NULL REFERENCES public.persons(id),
  registration_open boolean NOT NULL DEFAULT false,
  registration_changed_at timestamptz,
  registration_changed_by uuid REFERENCES public.persons(id),
  page_live boolean NOT NULL DEFAULT false,
  page_changed_at timestamptz,
  page_changed_by uuid REFERENCES public.persons(id),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT program_version_releases_registration_check CHECK (
    (registration_changed_at IS NULL) = (registration_changed_by IS NULL)
    AND (NOT registration_open OR registration_changed_at IS NOT NULL)),
  CONSTRAINT program_version_releases_page_check CHECK (
    (page_changed_at IS NULL) = (page_changed_by IS NULL)
    AND (NOT page_live OR page_changed_at IS NOT NULL)),
  CONSTRAINT program_version_releases_revision_check CHECK (revision >= 1)
);
REVOKE ALL ON public.program_version_releases FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. Reads.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.program_release_json(p_version uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'programVersionId', r.program_version_id, 'revision', r.revision,
    'offeringId', r.offering_id, 'offeringVersionId', r.offering_version_id,
    'publishedAt', r.published_at,
    'registrationOpen', r.registration_open, 'registrationChangedAt', r.registration_changed_at,
    'pageLive', r.page_live, 'pageChangedAt', r.page_changed_at)
  FROM program_version_releases r WHERE r.program_version_id = p_version
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_release_json(uuid) FROM PUBLIC;

-- What follows from a version's answers. Each obligation names its reason;
-- requirements come from the organization's published requirements that
-- apply everywhere or in the chosen jurisdiction, and from the chosen
-- jurisdiction's published requirements of any owner.
CREATE FUNCTION becomuna_auth.program_review_json(p_version uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  s program_version_settings%ROWTYPE;
  options jsonb := becomuna_auth.program_configuration_options();
  minors boolean;
  ages text;
  org jsonb := '[]'::jsonb;
  families jsonb := '[]'::jsonb;
  acks jsonb := '[]'::jsonb;
  claims jsonb := '[]'::jsonb;
  item record;
  label text;
BEGIN
  SELECT * INTO s FROM program_version_settings WHERE program_version_id = p_version;
  IF s.program_version_id IS NULL THEN
    RETURN NULL;
  END IF;
  minors := s.audience IN ('minors','both');
  ages := CASE
    WHEN s.max_age IS NULL THEN 'ages ' || s.min_age || ' and up'
    ELSE 'ages ' || s.min_age || ' to ' || s.max_age END;

  -- What the organization must do.
  IF minors THEN
    org := org || jsonb_build_object('id', 'staff_screening', 'state', 'pending',
      'label', 'Background checks for every adult who works with learners',
      'reason', 'Because the program serves minors');
  END IF;
  IF s.attendance_style = 'daily_sign_in_out' THEN
    org := org || jsonb_build_object('id', 'sign_in_out', 'state', 'pending',
      'label', 'Daily sign-in and sign-out by an authorized adult',
      'reason', 'Because attendance uses daily sign-in and sign-out');
  END IF;
  IF s.learners_per_adult IS NOT NULL THEN
    org := org || jsonb_build_object('id', 'staffing_ratio', 'state', 'pending',
      'label', 'At least one adult for every ' || s.learners_per_adult || ' learners',
      'reason', 'Because the rules set a learner-to-adult ratio');
  END IF;
  IF s.curriculum_approval_required THEN
    org := org || jsonb_build_object('id', 'curriculum_approval', 'state', 'pending',
      'label', 'Approve the curriculum before classes start',
      'reason', 'Because the rules require curriculum approval');
  END IF;
  IF s.is_credit THEN
    FOR item IN
      SELECT c.position, coalesce(o.name, c.issuer_name) AS issuer
      FROM program_version_credentials c LEFT JOIN organizations o ON o.id = c.issuer_organization_id
      WHERE c.program_version_id = p_version AND c.outcome = 'credit' ORDER BY c.position
    LOOP
      org := org || jsonb_build_object('id', 'credit_issuer_' || item.position, 'state', 'pending',
        'label', 'Confirm ' || item.issuer || ' will award the credit',
        'reason', 'Because the program awards credit');
    END LOOP;
  END IF;
  FOR item IN SELECT f AS key, ord FROM unnest(s.funding_sources) WITH ORDINALITY AS u(f, ord) ORDER BY ord LOOP
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'fundingSources') o WHERE o->>'key' = item.key;
    org := org || jsonb_build_object('id', 'funding_' || item.key, 'state', 'pending',
      'label', 'Confirm the program is approved for ' || lower(coalesce(label, item.key)),
      'reason', 'Because families may pay with ' || lower(coalesce(label, item.key)));
  END LOOP;
  FOR item IN
    SELECT DISTINCT ON (r.id) rv.id AS version_id, r.title, r.jurisdiction_id, j.name AS jurisdiction, owner.name AS owner
    FROM requirements r
    JOIN requirement_versions rv ON rv.requirement_id = r.id AND rv.state = 'published'
    JOIN organizations owner ON owner.id = r.owner_id
    LEFT JOIN jurisdictions j ON j.id = r.jurisdiction_id
    WHERE (r.owner_id = s.organization_id AND (r.jurisdiction_id IS NULL OR r.jurisdiction_id = s.jurisdiction_id))
       OR (s.jurisdiction_id IS NOT NULL AND r.jurisdiction_id = s.jurisdiction_id)
    ORDER BY r.id, rv.revision DESC
  LOOP
    org := org || jsonb_build_object('id', 'requirement_' || item.version_id, 'state', 'pending',
      'label', item.title,
      'reason', CASE WHEN item.jurisdiction_id IS NULL THEN 'Because your organization requires it'
                ELSE 'Because ' || item.jurisdiction || ' requires it' END,
      'source', coalesce(item.jurisdiction, item.owner));
  END LOOP;

  -- What families must provide.
  IF minors THEN
    families := families
      || jsonb_build_object('id', 'birth_date', 'state', 'ready',
           'label', 'Each learner''s birth date', 'reason', 'Because the program is for ' || ages)
      || jsonb_build_object('id', 'guardian_contact', 'state', 'ready',
           'label', 'A parent or guardian''s contact details', 'reason', 'Because learners are minors');
  END IF;
  IF s.attendance_style = 'daily_sign_in_out' AND minors THEN
    families := families || jsonb_build_object('id', 'authorized_pickup', 'state', 'ready',
      'label', 'The adults allowed to sign learners in and out',
      'reason', 'Because attendance uses daily sign-in and sign-out');
  END IF;
  IF s.admission = 'application' THEN
    families := families || jsonb_build_object('id', 'application', 'state', 'ready',
      'label', 'An application', 'reason', 'Because learners are admitted by application');
  END IF;
  FOR item IN
    SELECT e.position, e.kind, e.description, e.verification FROM program_version_eligibility_rules e
    WHERE e.program_version_id = p_version ORDER BY e.position
  LOOP
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'eligibilityKinds') o WHERE o->>'key' = item.kind;
    families := families || jsonb_build_object('id', 'eligibility_' || item.position, 'state', 'ready',
      'label', CASE item.verification
        WHEN 'document' THEN 'A document showing: ' || item.description
        WHEN 'self_attested' THEN 'Confirmation that: ' || item.description
        ELSE item.description END,
      'reason', 'Because enrollment depends on ' || lower(coalesce(label, item.kind)));
  END LOOP;

  -- What families will see and acknowledge.
  IF minors THEN
    acks := acks || jsonb_build_object('id', 'guardian_consent', 'state', 'ready',
      'label', 'Guardian consent to participate', 'reason', 'Because learners are minors');
  END IF;
  IF s.refund_policy IS NOT NULL THEN
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'priceModels') o WHERE o->>'key' = s.price_model;
    acks := acks || jsonb_build_object('id', 'refund_terms', 'state', 'ready',
      'label', 'The refund policy', 'reason', 'Because the program charges ' || lower(coalesce(label, s.price_model)));
  END IF;
  IF s.price_model = 'subscription' THEN
    acks := acks || jsonb_build_object('id', 'recurring_billing', 'state', 'ready',
      'label', 'Billing ' || CASE s.billing_interval WHEN 'year' THEN 'each year' ELSE 'each month' END
        || ' until they cancel',
      'reason', 'Because the program is a subscription');
  END IF;
  IF s.waitlist THEN
    acks := acks || jsonb_build_object('id', 'waitlist', 'state', 'ready',
      'label', 'How the waitlist works', 'reason', 'Because places are limited to ' || s.capacity);
  END IF;
  IF s.delivery_mode IN ('online_live','blended','facilitated') THEN
    acks := acks || jsonb_build_object('id', 'online_sessions', 'state', 'ready',
      'label', 'How online sessions work', 'reason', 'Because sessions are held online');
  END IF;

  -- Claims the page makes that need evidence before they are shown as fact.
  IF s.is_credit THEN
    claims := claims || jsonb_build_object('id', 'credit', 'state', 'needs_evidence',
      'label', 'Awards credit', 'reason', 'The issuer''s agreement to award the credit');
  END IF;
  FOR item IN
    SELECT c.position, c.certifying_body FROM program_version_credentials c
    WHERE c.program_version_id = p_version AND c.certifying_body IS NOT NULL ORDER BY c.position
  LOOP
    claims := claims || jsonb_build_object('id', 'certification_' || item.position, 'state', 'needs_evidence',
      'label', 'Prepares learners for ' || item.certifying_body || ' certification',
      'reason', 'Evidence the program is aligned with ' || item.certifying_body);
  END LOOP;
  FOR item IN SELECT f AS key FROM unnest(s.funding_sources) AS u(f) LOOP
    SELECT o->>'label' INTO label FROM jsonb_array_elements(options->'fundingSources') o WHERE o->>'key' = item.key;
    claims := claims || jsonb_build_object('id', 'funding_' || item.key, 'state', 'needs_evidence',
      'label', 'Accepts ' || lower(coalesce(label, item.key)),
      'reason', 'The funding program''s approval');
  END LOOP;

  RETURN jsonb_build_object(
    'jurisdictionId', s.jurisdiction_id,
    'reviewedRevision', s.reviewed_revision,
    'reviewedAt', s.reviewed_at,
    'current', s.reviewed_revision = s.revision,
    'organization', org, 'families', families, 'acknowledgements', acks, 'claims', claims);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.program_review_json(uuid) FROM PUBLIC;

-- The review of a program version, with the jurisdictions to choose from.
CREATE FUNCTION becomuna_auth.get_program_review(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  IF NOT EXISTS (SELECT 1 FROM program_version_settings s
                 WHERE s.program_version_id = p_version AND s.organization_id = p_organization) THEN
    RETURN NULL;
  END IF;
  RETURN becomuna_auth.program_review_json(p_version) || jsonb_build_object(
    'jurisdictions', coalesce((
      SELECT jsonb_agg(jsonb_build_object('jurisdictionId', j.id, 'name', j.name, 'code', j.code)
        ORDER BY j.name, j.id)
      FROM jurisdictions j), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.get_program_review(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_program_review(uuid,text,uuid,uuid) TO becomuna_app;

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
    'page', jsonb_build_object(
      'headline', s.page_headline, 'summary', s.page_summary,
      'highlights', to_jsonb(s.page_highlights),
      'sections', coalesce((
        SELECT jsonb_agg(jsonb_build_object('heading', p.heading, 'body', p.body) ORDER BY p.position)
        FROM program_version_page_sections p WHERE p.program_version_id = s.program_version_id), '[]'::jsonb),
      'questions', coalesce((
        SELECT jsonb_agg(jsonb_build_object('question', q.question, 'answer', q.answer) ORDER BY q.position)
        FROM program_version_page_questions q WHERE q.program_version_id = s.program_version_id), '[]'::jsonb)),
    'review', jsonb_build_object(
      'jurisdictionId', s.jurisdiction_id,
      'reviewedRevision', s.reviewed_revision,
      'reviewedAt', s.reviewed_at,
      'current', coalesce(s.reviewed_revision = s.revision, false)),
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
      jsonb_build_object('id', 'pricing', 'complete', s.price_model IS NOT NULL),
      jsonb_build_object('id', 'website', 'complete', s.page_headline IS NOT NULL),
      jsonb_build_object('id', 'review', 'complete',
        coalesce(s.reviewed_revision = s.revision, false) OR coalesce(ver.state <> 'draft', false)),
      jsonb_build_object('id', 'publish', 'complete', ver.state = 'published')),
    'release', becomuna_auth.program_release_json(ver.id),
    'editable', ver.state = 'draft' AND s.program_version_id IS NOT NULL);
END $fn$;

-- ---------------------------------------------------------------------------
-- 3. Commands.
-- ---------------------------------------------------------------------------

-- Write the page of a draft program version: headline, summary, highlights,
-- sections and questions. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_page(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_page jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  item jsonb;
  ordinal integer := 0;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'page', p_page);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_page', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF jsonb_typeof(p_page) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_page->'headline') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_page->'summary') IS DISTINCT FROM 'string'
     OR jsonb_typeof(coalesce(p_page->'highlights','[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_page->'sections','[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_page->'questions','[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_page->'sections','[]'::jsonb)) > 8
     OR jsonb_array_length(coalesce(p_page->'questions','[]'::jsonb)) > 12
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_page->'highlights','[]'::jsonb)) h
                WHERE jsonb_typeof(h) <> 'string') THEN
    RAISE EXCEPTION 'program page is invalid' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  UPDATE program_version_settings SET
    page_headline = btrim(p_page->>'headline'),
    page_summary = btrim(p_page->>'summary'),
    page_highlights = ARRAY(SELECT btrim(h) FROM jsonb_array_elements_text(coalesce(p_page->'highlights','[]'::jsonb)) h),
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  DELETE FROM program_version_page_sections WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(coalesce(p_page->'sections','[]'::jsonb)) LOOP
    ordinal := ordinal + 1;
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program page section is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO program_version_page_sections(id, program_version_id, heading, body, position)
    VALUES (md5(p_version::text || ':page-section:' || ordinal)::uuid, p_version,
      btrim(coalesce(item->>'heading','')), btrim(coalesce(item->>'body','')), ordinal);
  END LOOP;
  ordinal := 0;
  DELETE FROM program_version_page_questions WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(coalesce(p_page->'questions','[]'::jsonb)) LOOP
    ordinal := ordinal + 1;
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program page question is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO program_version_page_questions(id, program_version_id, question, answer, position)
    VALUES (md5(p_version::text || ':page-question:' || ordinal)::uuid, p_version,
      btrim(coalesce(item->>'question','')), btrim(coalesce(item->>'answer','')), ordinal);
  END LOOP;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_page',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_page(uuid,text,uuid,uuid,integer,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_page(uuid,text,uuid,uuid,integer,jsonb,uuid) TO becomuna_app;

-- Confirm the review of a draft program version, optionally within a
-- jurisdiction. Every earlier step must be answered. Any later change to
-- the answers makes the review stale. Replays by command id.
CREATE FUNCTION becomuna_auth.confirm_program_review(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_jurisdiction uuid, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'jurisdictionId', p_jurisdiction);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'confirm_program_review', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  IF s.is_credit IS NULL OR s.attendance_style IS NULL OR s.meeting_pattern IS NULL
     OR s.admission IS NULL OR s.price_model IS NULL OR s.page_headline IS NULL THEN
    RAISE EXCEPTION 'program review needs every earlier step answered' USING ERRCODE = 'check_violation';
  END IF;
  IF p_jurisdiction IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jurisdictions j WHERE j.id = p_jurisdiction) THEN
    RAISE EXCEPTION 'the jurisdiction is not known' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE program_version_settings SET
    jurisdiction_id = p_jurisdiction,
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id,
    reviewed_revision = revision + 1, reviewed_at = clock_timestamp(), reviewed_by = actor_id
  WHERE program_version_id = p_version;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'confirm_program_review',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.confirm_program_review(uuid,text,uuid,uuid,integer,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.confirm_program_review(uuid,text,uuid,uuid,integer,uuid,uuid) TO becomuna_app;

-- Publish a reviewed draft: the version becomes published, the program
-- active, and an available offering is created for families to register
-- through. Registration stays closed and the page stays down until their
-- own commands. Replays by command id.
CREATE FUNCTION becomuna_auth.publish_configured_program(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  prog programs%ROWTYPE;
  offering uuid := md5(p_version::text || ':offering')::uuid;
  offering_version uuid := md5(p_version::text || ':offering-version')::uuid;
  stamp timestamptz := clock_timestamp();
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'publish_configured_program', request_data);
    RETURN becomuna_auth.program_release_json(p_version);
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  IF s.reviewed_revision IS DISTINCT FROM s.revision THEN
    RAISE EXCEPTION 'program review is not confirmed for these answers' USING ERRCODE = 'check_violation';
  END IF;
  SELECT p.* INTO prog FROM programs p JOIN program_versions v ON v.program_id = p.id
  WHERE v.id = p_version FOR UPDATE OF p;
  UPDATE program_versions SET state = 'published', published_at = stamp,
    configuration = configuration || jsonb_build_object('creditEligible', s.is_credit)
  WHERE id = p_version;
  UPDATE programs SET status = 'active' WHERE id = prog.id AND status = 'draft';
  INSERT INTO offerings(id, program_id, title, status) VALUES (offering, prog.id, prog.title, 'available');
  INSERT INTO offering_versions(id, offering_id, program_version_id, revision, configuration, state, published_at)
  VALUES (offering_version, offering, p_version, 1, jsonb_build_object('creditEligible', s.is_credit),
    'published', stamp);
  INSERT INTO program_version_releases(program_version_id, organization_id, offering_id, offering_version_id,
    published_at, published_by)
  VALUES (p_version, p_organization, offering, offering_version, stamp, actor_id);
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'publish_configured_program',
    request_data, jsonb_build_object('programVersionId', p_version, 'offeringId', offering));
  RETURN becomuna_auth.program_release_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_configured_program(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_configured_program(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;

-- Lock a published version's release for a change at the expected revision.
CREATE FUNCTION becomuna_auth.lock_program_release_for_change(
  p_organization uuid, p_version uuid, p_expected integer
) RETURNS public.program_version_releases
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r program_version_releases%ROWTYPE;
BEGIN
  SELECT * INTO r FROM program_version_releases
  WHERE program_version_id = p_version AND organization_id = p_organization FOR UPDATE;
  IF r.program_version_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM program_version_settings s
               WHERE s.program_version_id = p_version AND s.organization_id = p_organization) THEN
      RAISE EXCEPTION 'program version is not published' USING ERRCODE = 'check_violation';
    END IF;
    RAISE EXCEPTION 'program version unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_expected IS NULL OR r.revision <> p_expected THEN
    RAISE EXCEPTION 'program release revision conflict' USING ERRCODE = '40001';
  END IF;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.lock_program_release_for_change(uuid,uuid,integer) FROM PUBLIC;

-- Open or close registration for a published program. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_registration(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_open boolean, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  r program_version_releases%ROWTYPE;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'open', p_open);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_registration', request_data);
    RETURN becomuna_auth.program_release_json(p_version);
  END IF;
  IF p_open IS NULL THEN
    RAISE EXCEPTION 'program registration is invalid' USING ERRCODE = 'check_violation';
  END IF;
  r := becomuna_auth.lock_program_release_for_change(p_organization, p_version, p_expected);
  IF r.registration_open = p_open THEN
    RAISE EXCEPTION 'program registration is already %', CASE WHEN p_open THEN 'open' ELSE 'closed' END
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE program_version_releases SET registration_open = p_open,
    registration_changed_at = clock_timestamp(), registration_changed_by = actor_id, revision = revision + 1
  WHERE program_version_id = p_version;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_registration',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', r.revision + 1));
  RETURN becomuna_auth.program_release_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_registration(uuid,text,uuid,uuid,integer,boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_registration(uuid,text,uuid,uuid,integer,boolean,uuid) TO becomuna_app;

-- Put a published program's page live or take it down. Replays by command id.
CREATE FUNCTION becomuna_auth.set_program_page_live(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_live boolean, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  r program_version_releases%ROWTYPE;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'live', p_live);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_page_live', request_data);
    RETURN becomuna_auth.program_release_json(p_version);
  END IF;
  IF p_live IS NULL THEN
    RAISE EXCEPTION 'program page state is invalid' USING ERRCODE = 'check_violation';
  END IF;
  r := becomuna_auth.lock_program_release_for_change(p_organization, p_version, p_expected);
  IF r.page_live = p_live THEN
    RAISE EXCEPTION 'program page is already %', CASE WHEN p_live THEN 'live' ELSE 'down' END
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE program_version_releases SET page_live = p_live,
    page_changed_at = clock_timestamp(), page_changed_by = actor_id, revision = revision + 1
  WHERE program_version_id = p_version;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_page_live',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', r.revision + 1));
  RETURN becomuna_auth.program_release_json(p_version);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.set_program_page_live(uuid,text,uuid,uuid,integer,boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_program_page_live(uuid,text,uuid,uuid,integer,boolean,uuid) TO becomuna_app;

-- The public page of a program whose published page is live: what the
-- author wrote and the facts from its answers. Nothing for anyone else.
CREATE FUNCTION becomuna_auth.public_program_page(p_program uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'programId', p.id, 'title', p.title,
    'organizationName', o.name,
    'registrationOpen', r.registration_open,
    'settings', becomuna_auth.program_settings_json(v.id) - 'review' - 'blueprintVersionId' - 'revision')
  FROM programs p
  JOIN program_versions v ON v.program_id = p.id AND v.state = 'published'
  JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live
  JOIN organizations o ON o.id = p.publisher_id
  WHERE p.id = p_program AND p.status = 'active'
  ORDER BY v.revision DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.public_program_page(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.public_program_page(uuid) TO becomuna_app;