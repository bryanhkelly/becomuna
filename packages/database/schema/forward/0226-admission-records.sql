-- What an application says, the documents that support it, an applicant the
-- school enters itself, and leaving a program. An application was only a
-- request with no answers, and nothing could end a program enrollment.

CREATE TABLE public.application_details (
  application_id uuid PRIMARY KEY REFERENCES public.applications(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  revision integer NOT NULL,
  year_level text,
  previous_school text,
  home_address text,
  contact_phone text,
  emergency_name text,
  emergency_phone text,
  message text,
  signed_name text,
  signed_statement text,
  signed_by uuid REFERENCES public.persons(id),
  signed_at timestamptz,
  CONSTRAINT application_details_revision_check CHECK (revision >= 1),
  CONSTRAINT application_details_lengths CHECK (
    length(year_level) <= 80 AND length(previous_school) <= 200 AND length(home_address) <= 500
    AND length(contact_phone) <= 40 AND length(emergency_name) <= 160 AND length(emergency_phone) <= 40
    AND length(message) <= 4000 AND length(signed_name) <= 160 AND length(signed_statement) <= 1000),
  CONSTRAINT application_details_signature_check CHECK (
    num_nonnulls(signed_name, signed_statement, signed_by, signed_at) IN (0, 4))
);

CREATE TABLE public.application_documents (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  kind text NOT NULL,
  file_name text NOT NULL,
  scan_provider text,
  scan_reference text,
  scanned_at timestamptz,
  removed_at timestamptz,
  review_state text NOT NULL DEFAULT 'pending',
  review_note text,
  reviewed_by uuid REFERENCES public.persons(id),
  reviewed_at timestamptz,
  CONSTRAINT application_documents_kind_check CHECK (
    kind IN ('proof_of_age', 'proof_of_address', 'guardianship', 'prior_records', 'other')),
  CONSTRAINT application_documents_scan_check CHECK (
    num_nonnulls(scan_provider, scan_reference, scanned_at) IN (0, 3)),
  CONSTRAINT application_documents_review_check CHECK (
    review_state IN ('pending', 'accepted', 'rejected')
    AND (review_state = 'pending') = (reviewed_at IS NULL)
    AND (reviewed_at IS NULL) = (reviewed_by IS NULL)
    AND (review_state <> 'rejected' OR review_note IS NOT NULL)),
  CONSTRAINT application_documents_note_check CHECK (length(review_note) <= 2000)
);
CREATE INDEX ix_application_documents_application_id ON public.application_documents(application_id);

CREATE TABLE public.enrollment_exits (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  kind text NOT NULL,
  reason text NOT NULL,
  destination text,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  classes_ended integer NOT NULL,
  CONSTRAINT enrollment_exits_enrollment_key UNIQUE (enrollment_id),
  CONSTRAINT enrollment_exits_kind_check CHECK (kind IN ('withdrawn', 'transferred')),
  CONSTRAINT enrollment_exits_destination_check CHECK ((kind = 'transferred') = (destination IS NOT NULL)),
  CONSTRAINT enrollment_exits_lengths CHECK (length(reason) BETWEEN 1 AND 2000 AND length(destination) <= 200)
);

REVOKE ALL ON public.application_details, public.application_documents, public.enrollment_exits
  FROM PUBLIC, becomuna_app;

-- The application, when the signed-in person may act on it: as the applicant
-- or their enrollment guardian, or as enrollment staff.
CREATE FUNCTION becomuna_auth.application_access(p_application uuid)
RETURNS TABLE (
  application_id uuid, person_id uuid, deployment_id uuid, operation_id uuid,
  organization_id uuid, state text, represents boolean, staff boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT * FROM (
    SELECT a.id, a.person_id, dep.id, dep.operation_id, op.operator_id, a.state,
           becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id) AS represents,
           becomuna_auth.actor_covers(scope.id, 'write_enrollment') AS staff
      FROM applications a
      JOIN deployments dep ON dep.id = a.deployment_id
      JOIN operations op ON op.id = dep.operation_id AND op.status = 'active'
      JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = op.id
     WHERE a.id = p_application AND becomuna_auth.actor() IS NOT NULL
  ) found WHERE found.represents OR found.staff
$$;

-- ---------------------------------------------------------------------------
-- 1. Details and signature.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.application_details_readback(p_application uuid)
RETURNS TABLE (
  application_id uuid, revision integer, year_level text, previous_school text,
  home_address text, contact_phone text, emergency_name text, emergency_phone text,
  message text, signed_name text, signed_statement text, signed_at timestamptz,
  editable boolean, may_sign boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT acc.application_id, COALESCE(d.revision, 0), d.year_level, d.previous_school,
         d.home_address, d.contact_phone, d.emergency_name, d.emergency_phone,
         d.message, d.signed_name, d.signed_statement, d.signed_at,
         acc.state = 'draft', acc.state = 'draft' AND acc.represents
    FROM becomuna_auth.application_access(p_application) acc
    LEFT JOIN application_details d ON d.application_id = acc.application_id
$$;

-- Saves the answers while the application is a draft. Every change removes
-- the earlier signature, so a signature always covers the answers beside it.
-- Only the applicant or their guardian signs; staff may fill in answers.
CREATE FUNCTION becomuna_auth.save_application_details(
  p_session uuid, p_digest text, p_application uuid, p_expected integer,
  p_year_level text, p_previous_school text, p_home_address text, p_contact_phone text,
  p_emergency_name text, p_emergency_phone text, p_message text,
  p_signed_name text, p_statement text
) RETURNS TABLE (application_id uuid, revision integer, signed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  acc record;
  saved application_details%ROWTYPE;
  wanted application_details%ROWTYPE;
  signing boolean := NULLIF(btrim(p_signed_name), '') IS NOT NULL;
BEGIN
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM applications a WHERE a.id = p_application AND a.state = 'draft' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application is not a draft' USING ERRCODE = 'check_violation';
  END IF;
  IF signing AND NOT acc.represents THEN
    RAISE EXCEPTION 'only the applicant or their guardian signs' USING ERRCODE = 'check_violation';
  END IF;
  wanted.year_level := NULLIF(btrim(p_year_level), '');
  wanted.previous_school := NULLIF(btrim(p_previous_school), '');
  wanted.home_address := NULLIF(btrim(p_home_address), '');
  wanted.contact_phone := NULLIF(btrim(p_contact_phone), '');
  wanted.emergency_name := NULLIF(btrim(p_emergency_name), '');
  wanted.emergency_phone := NULLIF(btrim(p_emergency_phone), '');
  wanted.message := NULLIF(btrim(p_message), '');
  IF signing THEN
    wanted.signed_name := btrim(p_signed_name);
    wanted.signed_statement := btrim(p_statement);
    IF COALESCE(wanted.signed_statement, '') = '' OR wanted.home_address IS NULL
       OR wanted.contact_phone IS NULL OR wanted.emergency_name IS NULL
       OR wanted.emergency_phone IS NULL THEN
      RAISE EXCEPTION 'complete the details before signing' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT * INTO saved FROM application_details d WHERE d.application_id = p_application FOR UPDATE;
  -- The same save sent again returns what it stored.
  IF saved.application_id IS NOT NULL AND saved.revision = p_expected + 1
     AND saved.updated_by = actor_id
     AND (saved.year_level, saved.previous_school, saved.home_address, saved.contact_phone,
          saved.emergency_name, saved.emergency_phone, saved.message, saved.signed_name, saved.signed_statement)
       IS NOT DISTINCT FROM
         (wanted.year_level, wanted.previous_school, wanted.home_address, wanted.contact_phone,
          wanted.emergency_name, wanted.emergency_phone, wanted.message, wanted.signed_name, wanted.signed_statement) THEN
    RETURN QUERY SELECT saved.application_id, saved.revision, saved.signed_at;
    RETURN;
  END IF;
  IF COALESCE(saved.revision, 0) IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'application details revision conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO application_details AS d (
    application_id, updated_at, updated_by, revision, year_level, previous_school, home_address,
    contact_phone, emergency_name, emergency_phone, message, signed_name, signed_statement, signed_by, signed_at)
  VALUES (p_application, clock_timestamp(), actor_id, p_expected + 1, wanted.year_level,
    wanted.previous_school, wanted.home_address, wanted.contact_phone, wanted.emergency_name,
    wanted.emergency_phone, wanted.message, wanted.signed_name, wanted.signed_statement,
    CASE WHEN signing THEN actor_id END, CASE WHEN signing THEN clock_timestamp() END)
  ON CONFLICT ON CONSTRAINT application_details_pkey DO UPDATE SET
    updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by, revision = EXCLUDED.revision,
    year_level = EXCLUDED.year_level, previous_school = EXCLUDED.previous_school,
    home_address = EXCLUDED.home_address, contact_phone = EXCLUDED.contact_phone,
    emergency_name = EXCLUDED.emergency_name, emergency_phone = EXCLUDED.emergency_phone,
    message = EXCLUDED.message, signed_name = EXCLUDED.signed_name,
    signed_statement = EXCLUDED.signed_statement, signed_by = EXCLUDED.signed_by, signed_at = EXCLUDED.signed_at
  RETURNING d.* INTO saved;
  RETURN QUERY SELECT saved.application_id, saved.revision, saved.signed_at;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Supporting documents. They never become shared assets.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.guard_application_document_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.activated_asset_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.application_documents x WHERE x.upload_id = NEW.id) THEN
    RAISE EXCEPTION 'application document cannot become a shared asset' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER application_document_upload_guard
  BEFORE UPDATE OF activated_asset_id ON public.file_upload_intents
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_application_document_upload();

CREATE FUNCTION becomuna_auth.reserve_application_document(
  p_session uuid, p_digest text, p_application uuid, p_upload uuid, p_kind text,
  p_file_name text, p_type text, p_size integer, p_sha text
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  acc record;
  name text := btrim(p_file_name);
  intent file_upload_intents%ROWTYPE;
  binding application_documents%ROWTYPE;
BEGIN
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF acc.state NOT IN ('draft', 'submitted', 'under_review')
     OR p_upload IS NULL OR name IS NULL OR length(name) NOT BETWEEN 1 AND 255
     OR name ~ '[/\\[:cntrl:]]'
     OR p_type IS NULL OR p_type NOT IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
     OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 26214400
     OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'application document is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM applications a WHERE a.id = p_application FOR UPDATE;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id = p_upload FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO binding FROM application_documents x WHERE x.upload_id = p_upload;
    IF NOT FOUND OR binding.application_id <> p_application OR binding.kind <> p_kind
       OR binding.file_name <> name OR intent.actor_id <> actor_id
       OR intent.content_type <> p_type OR intent.byte_size <> p_size OR intent.sha256 <> p_sha THEN
      RAISE EXCEPTION 'upload payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN NEXT intent;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM application_documents x
       JOIN file_upload_intents u ON u.id = x.upload_id
      WHERE x.application_id = p_application AND x.removed_at IS NULL
        AND (x.scanned_at IS NOT NULL OR (u.state = 'pending' AND u.expires_at > now()))) >= 20 THEN
    RAISE EXCEPTION 'too many application documents' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO file_upload_intents (id, organization_id, operation_id, actor_id, content_type, byte_size, sha256, expires_at)
  VALUES (p_upload, acc.organization_id, acc.operation_id, actor_id, p_type, p_size, p_sha, clock_timestamp() + interval '15 minutes')
  RETURNING * INTO intent;
  INSERT INTO application_documents (upload_id, application_id, kind, file_name)
  VALUES (p_upload, p_application, p_kind, name);
  RETURN NEXT intent;
END $$;

-- One stored document, for the person finishing its upload or opening it.
CREATE FUNCTION becomuna_auth.read_application_document(p_application uuid, p_upload uuid)
RETURNS TABLE (
  upload_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text,
  state text, expires_at timestamptz, file_name text, scanned_at timestamptz, uploaded_by_actor boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT u.id, u.organization_id, u.content_type, u.byte_size, u.sha256, u.state,
         u.expires_at, x.file_name, x.scanned_at, u.actor_id = becomuna_auth.actor()
    FROM becomuna_auth.application_access(p_application) acc
    JOIN application_documents x ON x.application_id = acc.application_id AND x.removed_at IS NULL
    JOIN file_upload_intents u ON u.id = x.upload_id
   WHERE x.upload_id = p_upload
     AND (x.scanned_at IS NOT NULL OR u.actor_id = becomuna_auth.actor())
$$;

CREATE FUNCTION becomuna_auth.finish_application_document(
  p_session uuid, p_digest text, p_application uuid, p_upload uuid,
  p_provider text, p_reference text, p_sha text
) RETURNS TABLE (upload_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  binding application_documents%ROWTYPE;
  intent file_upload_intents%ROWTYPE;
  stamp timestamptz := clock_timestamp();
BEGIN
  SELECT x.* INTO binding FROM application_documents x
   WHERE x.upload_id = p_upload AND x.application_id = p_application AND x.removed_at IS NULL FOR UPDATE;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id = p_upload FOR UPDATE;
  IF binding.upload_id IS NULL OR intent.actor_id IS DISTINCT FROM actor_id
     OR NOT EXISTS (SELECT 1 FROM becomuna_auth.application_access(p_application)) THEN
    RAISE EXCEPTION 'application document unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF binding.scanned_at IS NULL THEN
    IF NOT (intent.state = 'verified' OR (intent.state = 'pending' AND intent.expires_at > stamp))
       OR p_sha IS DISTINCT FROM intent.sha256
       OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
       OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
      RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE = 'check_violation';
    END IF;
    IF intent.state = 'pending' THEN
      UPDATE file_upload_intents SET state = 'verified', verified_at = stamp WHERE id = p_upload;
    END IF;
    UPDATE application_documents x
       SET scan_provider = p_provider, scan_reference = p_reference, scanned_at = stamp
     WHERE x.upload_id = p_upload;
  END IF;
  RETURN QUERY SELECT p_upload;
END $$;

CREATE FUNCTION becomuna_auth.application_documents_readback(p_application uuid)
RETURNS TABLE (
  document_id uuid, kind text, file_name text, content_type text, byte_size integer,
  added_at timestamptz, review_state text, review_note text, reviewed_at timestamptz, removable boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT x.upload_id, x.kind, x.file_name, u.content_type, u.byte_size, x.scanned_at,
         x.review_state, x.review_note, x.reviewed_at,
         x.review_state <> 'accepted' AND acc.state IN ('draft', 'submitted', 'under_review')
           AND (acc.represents OR u.actor_id = becomuna_auth.actor())
    FROM becomuna_auth.application_access(p_application) acc
    JOIN application_documents x ON x.application_id = acc.application_id
     AND x.removed_at IS NULL AND x.scanned_at IS NOT NULL
    JOIN file_upload_intents u ON u.id = x.upload_id
   ORDER BY x.scanned_at, x.upload_id
$$;

CREATE FUNCTION becomuna_auth.remove_application_document(
  p_session uuid, p_digest text, p_application uuid, p_document uuid
) RETURNS TABLE (document_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  acc record;
  binding application_documents%ROWTYPE;
BEGIN
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  SELECT x.* INTO binding FROM application_documents x
   WHERE x.upload_id = p_document AND x.application_id = p_application FOR UPDATE;
  IF acc.application_id IS NULL OR binding.upload_id IS NULL OR NOT (acc.represents OR EXISTS (
    SELECT 1 FROM file_upload_intents u WHERE u.id = p_document AND u.actor_id = actor_id)) THEN
    RAISE EXCEPTION 'application document unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF binding.removed_at IS NULL THEN
    IF binding.review_state = 'accepted' OR acc.state NOT IN ('draft', 'submitted', 'under_review') THEN
      RAISE EXCEPTION 'application document cannot be removed' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE application_documents x SET removed_at = clock_timestamp() WHERE x.upload_id = p_document;
  END IF;
  RETURN QUERY SELECT p_document;
END $$;

-- Staff accept a document, or say what is wrong with it. The applicant reads
-- the note. A guardian who also works at the school cannot review their own
-- child's documents.
CREATE FUNCTION becomuna_auth.review_application_document(
  p_session uuid, p_digest text, p_application uuid, p_document uuid, p_state text, p_note text
) RETURNS TABLE (document_id uuid, review_state text, reviewed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  acc record;
  binding application_documents%ROWTYPE;
  note text := NULLIF(btrim(p_note), '');
BEGIN
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  IF acc.application_id IS NULL OR NOT acc.staff OR acc.represents THEN
    RAISE EXCEPTION 'application document unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT x.* INTO binding FROM application_documents x
   WHERE x.upload_id = p_document AND x.application_id = p_application
     AND x.removed_at IS NULL AND x.scanned_at IS NOT NULL FOR UPDATE;
  IF binding.upload_id IS NULL THEN
    RAISE EXCEPTION 'application document unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('accepted', 'rejected') OR (p_state = 'rejected' AND note IS NULL) THEN
    RAISE EXCEPTION 'document review is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF binding.review_state IS DISTINCT FROM p_state OR binding.review_note IS DISTINCT FROM note THEN
    UPDATE application_documents x
       SET review_state = p_state, review_note = note, reviewed_by = actor_id, reviewed_at = clock_timestamp()
     WHERE x.upload_id = p_document RETURNING x.* INTO binding;
  END IF;
  RETURN QUERY SELECT binding.upload_id, binding.review_state, binding.reviewed_at;
END $$;

-- ---------------------------------------------------------------------------
-- 3. An applicant the school enters itself, from a paper form or a visit.
-- ---------------------------------------------------------------------------

-- Creates the person, their record at the operation and a draft application.
-- A person of the same name and birth date already on record here is refused:
-- the school applies for that person instead of making a second record.
CREATE FUNCTION becomuna_auth.enter_applicant(
  p_session uuid, p_digest text, p_operation uuid, p_deployment uuid, p_person uuid, p_application uuid,
  p_given_name text, p_family_name text, p_birth_date date
) RETURNS TABLE (application_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  dep deployments%ROWTYPE;
  given text := btrim(p_given_name);
  family text := btrim(p_family_name);
  existing applications%ROWTYPE;
BEGIN
  SELECT * INTO dep FROM deployments d WHERE d.id = p_deployment AND d.operation_id = p_operation;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'program access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_person IS NULL OR p_application IS NULL OR dep.state <> 'active'
     OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR family IS NULL OR length(family) NOT BETWEEN 1 AND 80
     OR p_birth_date IS NULL OR p_birth_date > CURRENT_DATE
     OR p_birth_date < (CURRENT_DATE - interval '120 years')::date THEN
    RAISE EXCEPTION 'applicant details are not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('enter-applicant:' || dep.operation_id::text, 0));
  SELECT * INTO existing FROM applications a WHERE a.id = p_application;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person OR existing.deployment_id IS DISTINCT FROM p_deployment
       OR NOT EXISTS (
         SELECT 1 FROM persons p
           JOIN person_operation_profiles f ON f.person_id = p.id AND f.operation_id = dep.operation_id
          WHERE p.id = p_person AND p.given_name = given AND p.family_name = family
            AND f.birth_date = p_birth_date) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.person_id, existing.state;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM person_operation_profiles f JOIN persons p ON p.id = f.person_id
     WHERE f.operation_id = dep.operation_id AND f.birth_date = p_birth_date
       AND lower(p.given_name) = lower(given) AND lower(p.family_name) = lower(family)
  ) THEN
    RAISE EXCEPTION 'person already on record' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO persons (id, given_name, family_name, status) VALUES (p_person, given, family, 'active');
  INSERT INTO person_operation_profiles (id, person_id, operation_id, display_name, birth_date)
  VALUES (gen_random_uuid(), p_person, dep.operation_id, given || ' ' || family, p_birth_date);
  INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
  VALUES (p_application, dep.id, p_person, NULL, 'draft');
  RETURN QUERY SELECT p_application, p_person, 'draft'::text;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Leaving a program.
-- ---------------------------------------------------------------------------

-- Ends the enrollment, its class places, cohort membership and year-level
-- placement in one step and keeps every record. A place that opens is offered
-- to the next person waiting.
CREATE FUNCTION becomuna_auth.end_program_enrollment(
  p_session uuid, p_digest text, p_enrollment uuid, p_exit uuid,
  p_kind text, p_reason text, p_destination text
) RETURNS TABLE (exit_id uuid, enrollment_id uuid, state text, classes_ended integer, ended_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  enr enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  prior enrollment_exits%ROWTYPE;
  place record;
  ended integer := 0;
  stamp timestamptz;
  win_id uuid;
  why text := btrim(p_reason);
  destination_name text := NULLIF(btrim(p_destination), '');
BEGIN
  SELECT * INTO enr FROM enrollments e WHERE e.id = p_enrollment;
  SELECT * INTO dep FROM deployments d WHERE d.id = enr.deployment_id;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'enrollment access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_exit IS NULL OR p_kind IS NULL OR p_kind NOT IN ('withdrawn', 'transferred')
     OR why IS NULL OR length(why) NOT BETWEEN 1 AND 2000
     OR (p_kind = 'transferred') <> (destination_name IS NOT NULL)
     OR length(destination_name) > 200 THEN
    RAISE EXCEPTION 'enrollment exit is not valid' USING ERRCODE = 'check_violation';
  END IF;
  -- Classes first, as every enrollment command locks them.
  PERFORM c.id FROM classes c
   WHERE c.id IN (SELECT ce.class_id FROM class_enrollments ce WHERE ce.enrollment_id = p_enrollment)
   ORDER BY c.id FOR UPDATE;
  SELECT * INTO enr FROM enrollments e WHERE e.id = p_enrollment FOR UPDATE;
  SELECT * INTO prior FROM enrollment_exits x WHERE x.enrollment_id = p_enrollment;
  IF FOUND THEN
    IF prior.id IS DISTINCT FROM p_exit OR prior.kind <> p_kind OR prior.reason <> why
       OR prior.destination IS DISTINCT FROM destination_name THEN
      RAISE EXCEPTION 'enrollment already ended' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT prior.id, enr.id, enr.state, prior.classes_ended, enr.ends_at;
    RETURN;
  END IF;
  IF enr.state NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'enrollment is not current' USING ERRCODE = 'check_violation';
  END IF;
  stamp := clock_timestamp();
  -- Nobody who has left keeps a place in line. A seat offered to them is
  -- released for the next person.
  FOR place IN
    SELECT w.id, w.window_id, w.state, r.id AS hold_id
      FROM waitlist_entries w
      JOIN registration_windows rw ON rw.id = w.window_id
      LEFT JOIN seat_reservations r ON r.waitlist_id = w.id AND r.state = 'held'
     WHERE rw.deployment_id = dep.id AND w.person_id = enr.person_id
       AND w.state IN ('waiting', 'offered')
     ORDER BY w.id
  LOOP
    UPDATE waitlist_entries w SET state = 'cancelled' WHERE w.id = place.id;
    IF place.hold_id IS NOT NULL THEN
      UPDATE seat_reservations r SET state = 'released' WHERE r.id = place.hold_id;
      PERFORM becomuna_auth.promote_waitlist(place.window_id, gen_random_uuid());
    END IF;
  END LOOP;
  FOR place IN
    SELECT ce.id, ce.class_id FROM class_enrollments ce
     WHERE ce.enrollment_id = p_enrollment AND ce.state IN ('pending', 'active')
     ORDER BY ce.class_id, ce.id FOR UPDATE
  LOOP
    UPDATE class_enrollments ce SET state = 'withdrawn', ends_at = stamp
     WHERE ce.id = place.id;
    ended := ended + 1;
    SELECT w.id INTO win_id FROM registration_windows w
     WHERE w.class_id = place.class_id AND w.state = 'open' ORDER BY w.opens_at DESC LIMIT 1;
    PERFORM becomuna_auth.promote_waitlist(win_id, gen_random_uuid());
  END LOOP;
  -- A membership or placement that has not begun ends as it begins.
  UPDATE cohort_members m SET valid_to = GREATEST(stamp, m.valid_from + interval '1 microsecond')
   WHERE m.enrollment_id = p_enrollment AND (m.valid_to IS NULL OR m.valid_to > stamp);
  UPDATE academic_placements p SET valid_to = GREATEST(stamp, p.valid_from + interval '1 microsecond')
   WHERE p.enrollment_id = p_enrollment AND (p.valid_to IS NULL OR p.valid_to > stamp);
  UPDATE enrollments e SET state = p_kind, ends_at = stamp WHERE e.id = p_enrollment;
  INSERT INTO enrollment_exits (id, enrollment_id, kind, reason, destination, recorded_by, classes_ended)
  VALUES (p_exit, p_enrollment, p_kind, why, destination_name, actor_id, ended);
  RETURN QUERY SELECT p_exit, p_enrollment, p_kind, ended, stamp;
END $$;

-- How an enrollment ended, for enrollment staff only.
CREATE FUNCTION becomuna_auth.enrollment_exit_readback(p_enrollment uuid)
RETURNS TABLE (
  enrollment_id uuid, kind text, reason text, destination text, classes_ended integer,
  recorded_by_name text, recorded_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT x.enrollment_id, x.kind, x.reason, x.destination, x.classes_ended,
         p.given_name || ' ' || p.family_name, x.created_at
    FROM enrollment_exits x
    JOIN enrollments e ON e.id = x.enrollment_id
    JOIN deployments dep ON dep.id = e.deployment_id
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = dep.operation_id
    JOIN persons p ON p.id = x.recorded_by
   WHERE x.enrollment_id = p_enrollment AND becomuna_auth.actor() IS NOT NULL
     AND becomuna_auth.actor_covers(scope.id, 'write_enrollment')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.enrollment_exit_readback(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.enrollment_exit_readback(uuid) TO becomuna_app;

-- Whoever applied, or their guardian, can still read the program after its
-- registration window closes. This grants reading only: buying and
-- registering keep using can_see_deployment.
CREATE FUNCTION becomuna_auth.follows_application(p_deployment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor() IS NOT NULL AND EXISTS (
    SELECT 1 FROM applications a
     WHERE a.deployment_id = p_deployment
       AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id)
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.follows_application(uuid) FROM PUBLIC, becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_detail(p_deployment uuid)
 RETURNS TABLE(id uuid, name text, state text, operation_id uuid, offering_version_id uuid, offering_id uuid, program_id uuid, credit_eligible boolean, authorization_state text, starts_at timestamp with time zone, ends_at timestamp with time zone, timezone text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT d.id, d.name, d.state, d.operation_id, d.offering_version_id, off.id, off.program_id,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false),
         oa.state, d.starts_at, d.ends_at, c.timezone
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  LEFT JOIN LATERAL (
    SELECT state FROM operating_authorizations
    WHERE state = 'approved' AND (deployment_id = d.id
      OR id = becomuna_auth.operating_authorization_for(d.operation_id, d.id))
    ORDER BY valid_from DESC LIMIT 1
  ) oa ON true
  LEFT JOIN LATERAL (
    SELECT timezone FROM calendars WHERE operation_id = d.operation_id ORDER BY id LIMIT 1
  ) c ON true
  WHERE d.id = p_deployment AND (
    becomuna_auth.can_see_deployment(d.id) OR becomuna_auth.follows_application(d.id)
  );
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_classes(p_deployment uuid)
RETURNS TABLE (id uuid, title text, state text, delivery_mode text, capacity integer, session_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.title, c.state, c.delivery_mode, c.capacity,
         (SELECT count(*)::integer FROM class_sessions s WHERE s.class_id = c.id)
  FROM classes c
  WHERE c.deployment_id = p_deployment AND (
    becomuna_auth.can_see_deployment(p_deployment)
    OR becomuna_auth.follows_application(p_deployment)
  )
  ORDER BY c.id
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.application_access(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.guard_application_document_upload() FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.application_details_readback(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.save_application_details(uuid, text, uuid, integer, text, text, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_application_document(uuid, text, uuid, uuid, text, text, text, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_application_document(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.finish_application_document(uuid, text, uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.application_documents_readback(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.remove_application_document(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.review_application_document(uuid, text, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.enter_applicant(uuid, text, uuid, uuid, uuid, uuid, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.end_program_enrollment(uuid, text, uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.application_details_readback(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_application_details(uuid, text, uuid, integer, text, text, text, text, text, text, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.reserve_application_document(uuid, text, uuid, uuid, text, text, text, integer, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_application_document(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_application_document(uuid, text, uuid, uuid, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.application_documents_readback(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_application_document(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.review_application_document(uuid, text, uuid, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.enter_applicant(uuid, text, uuid, uuid, uuid, uuid, text, text, date) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.end_program_enrollment(uuid, text, uuid, uuid, text, text, text) TO becomuna_app;
