-- Program configuration, Phase 1 cleanup (WS-PROGRAM-CONFIGURATION).
--
-- Product owner's answers of 2026-12-21:
-- * Grade bands use the learner's grade on record: an academic placement
--   with the program's operator that is valid on the measured date. Without
--   one, the band's ages are checked from the birth date, as before.
-- * An age exception covers one learner in one class. Staff who manage
--   enrollment (or the organization) request it with a reason; someone who manages the class's
--   site (or the whole organization) approves or declines it, and may
--   revoke an approval. An approved exception admits a learner whose age is
--   outside the program's bands, only while the program allows exceptions.
-- * A credential's issuer organization is the program's organization or one
--   it has an accepted, current relationship with.
--
-- Also: a minors program refuses learners 18 or older unless a grade on
-- record places them in a selected band (a twelfth grader who is 18) or an
-- exception admits them; and the Workforce certificate blueprint admits
-- older teens only by exception (revision 2).
--
-- Age is still measured at the later of enrollment and class start for
-- "program start": programs have no start date until Phase 4.

-- ---------------------------------------------------------------------------
-- 1. Grade on record.
-- ---------------------------------------------------------------------------

-- Internal: a free-text grade level as a number: Pre-K is -1, kindergarten
-- 0, then 1 to 12. Null when it cannot be read.
CREATE FUNCTION becomuna_auth.program_grade_number(p_grade text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN g IN ('pk','prek','prekindergarten','tk','transitionalkindergarten') THEN -1
    WHEN g IN ('k','kg','kindergarten') THEN 0
    WHEN g ~ '^(grade)?[0-9]{1,2}(st|nd|rd|th)?(grade)?$'
      AND substring(g FROM '[0-9]{1,2}')::integer BETWEEN 1 AND 12
      THEN substring(g FROM '[0-9]{1,2}')::integer
  END
  FROM (SELECT regexp_replace(lower(coalesce(p_grade,'')), '[^a-z0-9]', '', 'g') AS g) x
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_grade_number(text) FROM PUBLIC;

-- Internal: the grade range of a grade band.
CREATE FUNCTION becomuna_auth.program_grade_band_range(p_band text, OUT low integer, OUT high integer)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT r.lo, r.hi FROM (VALUES
    ('grade_pre_k',-1,-1),('grade_k_2',0,2),('grade_3_5',3,5),('grade_6_8',6,8),('grade_9_12',9,12)
  ) r(key,lo,hi) WHERE r.key = p_band
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_grade_band_range(text) FROM PUBLIC;

-- Internal: the learner's grade on record with an organization on a date,
-- from the latest academic placement valid that day. Null when none.
CREATE FUNCTION becomuna_auth.program_learner_grade(p_person uuid, p_organization uuid, p_on date)
RETURNS integer LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.program_grade_number(ap.grade_level)
  FROM academic_placements ap
  JOIN academic_student_records sr ON sr.id = ap.student_record_id
  WHERE sr.person_id = p_person AND sr.institution_id = p_organization
    AND ap.valid_from::date <= p_on
    AND (ap.valid_to IS NULL OR ap.valid_to::date > p_on)
    AND becomuna_auth.program_grade_number(ap.grade_level) IS NOT NULL
  ORDER BY ap.valid_from DESC, ap.id
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_learner_grade(uuid,uuid,date) FROM PUBLIC;

-- A learner's eligibility for a program's audience at an instant, on the
-- operator organization's local date (UTC when it has none): 'eligible',
-- 'birth_date_required' or 'ineligible'. A grade program first reads the
-- grade on record; a learner placed in a selected grade band is eligible
-- whatever their age, and a minors program refuses a learner placed
-- outside its bands. Otherwise ages are checked, and a minors program
-- refuses anyone 18 or older.
CREATE OR REPLACE FUNCTION becomuna_auth.program_age_eligibility(
  p_settings public.program_version_settings, p_person uuid, p_operation uuid,
  p_class_start timestamptz, p_enrolled_at timestamptz
) RETURNS text LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE zone text; operator uuid; as_of date; birth date; age_years integer; grade integer;
BEGIN
  SELECT o.settings_timezone, o.id INTO zone, operator
  FROM operations op JOIN organizations o ON o.id = op.operator_id
  WHERE op.id = p_operation;
  as_of := CASE p_settings.age_measured_on
    WHEN 'cutoff_date' THEN p_settings.age_cutoff_date
    WHEN 'enrollment_date' THEN (p_enrolled_at AT TIME ZONE coalesce(zone, 'UTC'))::date
    ELSE (greatest(p_enrolled_at, coalesce(p_class_start, p_enrolled_at)) AT TIME ZONE coalesce(zone, 'UTC'))::date
  END;
  IF p_settings.minor_basis = 'grade' THEN
    grade := becomuna_auth.program_learner_grade(p_person, operator, as_of);
    IF grade IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM unnest(p_settings.minor_bands) band,
          LATERAL becomuna_auth.program_grade_band_range(band) r
        WHERE grade BETWEEN r.low AND r.high
      ) THEN
        RETURN 'eligible';
      ELSIF p_settings.audience = 'minors' THEN
        RETURN 'ineligible';
      END IF;
    END IF;
  END IF;
  SELECT pop.birth_date INTO birth FROM person_operation_profiles pop
  WHERE pop.person_id = p_person AND pop.operation_id = p_operation;
  IF birth IS NULL OR birth > as_of THEN
    RETURN 'birth_date_required';
  END IF;
  age_years := extract(year FROM age(as_of, birth))::integer;
  IF p_settings.audience = 'minors' AND age_years >= 18 THEN
    RETURN 'ineligible';
  END IF;
  IF becomuna_auth.program_age_selected(age_years, p_settings.minor_bands, p_settings.adult_bands,
       p_settings.custom_min_age, p_settings.custom_max_age) THEN
    RETURN 'eligible';
  END IF;
  RETURN 'ineligible';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.program_age_eligibility(public.program_version_settings,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. Age exceptions.
-- ---------------------------------------------------------------------------

CREATE TABLE public.program_age_exceptions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  program_version_id uuid NOT NULL REFERENCES public.program_version_settings(program_version_id),
  state text NOT NULL DEFAULT 'requested',
  reason text NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.persons(id),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by uuid REFERENCES public.persons(id),
  decided_at timestamptz,
  decision_note text,
  revision integer NOT NULL DEFAULT 1,
  CONSTRAINT program_age_exceptions_state_check CHECK (state IN ('requested','approved','declined','revoked')),
  CONSTRAINT program_age_exceptions_reason_check CHECK (reason = btrim(reason) AND length(reason) BETWEEN 1 AND 1000),
  CONSTRAINT program_age_exceptions_note_check CHECK (
    decision_note IS NULL OR (decision_note = btrim(decision_note) AND length(decision_note) BETWEEN 1 AND 1000)),
  CONSTRAINT program_age_exceptions_decision_check CHECK (
    (state = 'requested' AND decided_by IS NULL AND decided_at IS NULL)
    OR (state <> 'requested' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT program_age_exceptions_revision_check CHECK (revision >= 1)
);
CREATE UNIQUE INDEX program_age_exceptions_open_key ON public.program_age_exceptions(class_id, person_id)
  WHERE state IN ('requested','approved');
CREATE INDEX program_age_exceptions_organization_idx ON public.program_age_exceptions(organization_id, state);
REVOKE ALL ON public.program_age_exceptions FROM PUBLIC, becomuna_app;

-- Internal: the class's operation, deployment and operator, and its
-- program's settings.
CREATE FUNCTION becomuna_auth.program_exception_class(
  p_class uuid, OUT operation_id uuid, OUT deployment_id uuid, OUT operator_id uuid,
  OUT program_version_id uuid, OUT exceptions_allowed boolean
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.operation_id, d.id, op.operator_id, s.program_version_id, s.age_exceptions_allowed
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN operations op ON op.id = d.operation_id
  LEFT JOIN offering_versions ov ON ov.id = d.offering_version_id
  LEFT JOIN program_version_settings s ON s.program_version_id = ov.program_version_id
  WHERE c.id = p_class
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_exception_class(uuid) FROM PUBLIC;

-- Internal: whether the actor manages enrollment for the class, or the
-- whole organization.
CREATE FUNCTION becomuna_auth.program_exception_may_request(p_class uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE k record;
BEGIN
  SELECT * INTO k FROM becomuna_auth.program_exception_class(p_class);
  IF k.operation_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN becomuna_auth.actor_covers(becomuna_auth.resolve_scope_ref(k.operator_id, 'operation', k.operation_id), 'write_enrollment')
    OR becomuna_auth.has_role_permission(k.operation_id, k.deployment_id, p_class, 'write_enrollment')
    OR becomuna_auth.actor_has_organization_permission(k.operator_id, 'write_enrollment')
    OR becomuna_auth.actor_has_organization_permission(k.operator_id, 'manage_organization');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.program_exception_may_request(uuid) FROM PUBLIC;

-- Internal: whether the actor manages a site where the class is held, or
-- the whole organization.
CREATE FUNCTION becomuna_auth.program_exception_may_decide(p_class uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE k record;
BEGIN
  SELECT * INTO k FROM becomuna_auth.program_exception_class(p_class);
  IF k.operation_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN becomuna_auth.actor_has_organization_permission(k.operator_id, 'manage_organization')
    OR EXISTS (
      SELECT 1 FROM deployment_sites ds JOIN sites s ON s.id = ds.site_id
      WHERE ds.deployment_id = k.deployment_id AND s.owner_id = k.operator_id
        AND becomuna_auth.actor_covers(becomuna_auth.resolve_scope_ref(s.owner_id, 'site', s.id), 'manage_organization'));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.program_exception_may_decide(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.program_age_exception_json(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'classId', e.class_id, 'classTitle', c.title,
    'programId', pv.program_id, 'programTitle', p.title,
    'personId', e.person_id,
    'personName', coalesce(nullif(btrim(coalesce(pr.preferred_name, pr.given_name) || ' ' || pr.family_name), ''), 'Learner'),
    'state', e.state, 'reason', e.reason,
    'requestedAt', e.requested_at, 'decidedAt', e.decided_at, 'decisionNote', e.decision_note,
    'revision', e.revision,
    'mayDecide', becomuna_auth.program_exception_may_decide(e.class_id))
  FROM program_age_exceptions e
  JOIN classes c ON c.id = e.class_id
  JOIN program_versions pv ON pv.id = e.program_version_id
  JOIN programs p ON p.id = pv.program_id
  JOIN persons pr ON pr.id = e.person_id
  WHERE e.id = p_id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_age_exception_json(uuid) FROM PUBLIC;

-- Request an age exception for one learner in one class. Replays by
-- command id.
CREATE FUNCTION becomuna_auth.request_program_age_exception(
  p_session uuid, p_digest text, p_organization uuid, p_exception uuid,
  p_class uuid, p_person uuid, p_reason text, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  k record;
  next_reason text := btrim(coalesce(p_reason, ''));
  request_data jsonb := jsonb_build_object('organizationId', p_organization, 'exceptionId', p_exception,
    'classId', p_class, 'personId', p_person, 'reason', btrim(coalesce(p_reason, '')));
BEGIN
  SELECT * INTO k FROM becomuna_auth.program_exception_class(p_class);
  IF k.operator_id IS DISTINCT FROM p_organization OR NOT becomuna_auth.program_exception_may_request(p_class) THEN
    RAISE EXCEPTION 'class unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'request_program_age_exception', request_data);
    RETURN becomuna_auth.program_age_exception_json(p_exception);
  END IF;
  IF k.program_version_id IS NULL OR k.exceptions_allowed IS NOT TRUE THEN
    RAISE EXCEPTION 'program does not allow age exceptions' USING ERRCODE = 'check_violation';
  END IF;
  IF length(next_reason) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'age exception reason is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person) THEN
    RAISE EXCEPTION 'learner unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM program_age_exceptions WHERE id = p_exception) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO program_age_exceptions(id, organization_id, class_id, person_id, program_version_id, reason, requested_by)
  VALUES (p_exception, p_organization, p_class, p_person, k.program_version_id, next_reason, actor_id);
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'request_program_age_exception',
    request_data, jsonb_build_object('exceptionId', p_exception));
  RETURN becomuna_auth.program_age_exception_json(p_exception);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.request_program_age_exception(uuid,text,uuid,uuid,uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_program_age_exception(uuid,text,uuid,uuid,uuid,uuid,text,uuid) TO becomuna_app;

-- Approve or decline a requested exception, or revoke an approved one, at
-- the expected revision. Replays by command id.
CREATE FUNCTION becomuna_auth.decide_program_age_exception(
  p_session uuid, p_digest text, p_organization uuid, p_exception uuid,
  p_expected integer, p_decision text, p_note text, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  e program_age_exceptions%ROWTYPE;
  next_note text := nullif(btrim(coalesce(p_note, '')), '');
  next_state text;
  request_data jsonb := jsonb_build_object('organizationId', p_organization, 'exceptionId', p_exception,
    'expectedRevision', p_expected, 'decision', p_decision, 'note', nullif(btrim(coalesce(p_note, '')), ''));
BEGIN
  SELECT * INTO e FROM program_age_exceptions WHERE id = p_exception AND organization_id = p_organization FOR UPDATE;
  IF e.id IS NULL OR NOT becomuna_auth.program_exception_may_decide(e.class_id) THEN
    RAISE EXCEPTION 'age exception unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'decide_program_age_exception', request_data);
    RETURN becomuna_auth.program_age_exception_json(p_exception);
  END IF;
  next_state := CASE
    WHEN p_decision = 'approve' AND e.state = 'requested' THEN 'approved'
    WHEN p_decision = 'decline' AND e.state = 'requested' THEN 'declined'
    WHEN p_decision = 'revoke' AND e.state = 'approved' THEN 'revoked'
  END;
  IF p_expected IS NULL OR e.revision <> p_expected THEN
    RAISE EXCEPTION 'age exception revision conflict' USING ERRCODE = '40001';
  END IF;
  IF next_state IS NULL THEN
    RAISE EXCEPTION 'age exception decision % is not allowed', p_decision USING ERRCODE = 'check_violation';
  END IF;
  IF next_note IS NOT NULL AND length(next_note) > 1000 THEN
    RAISE EXCEPTION 'age exception note is invalid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE program_age_exceptions
  SET state = next_state, decided_by = actor_id, decided_at = clock_timestamp(),
      decision_note = next_note, revision = revision + 1
  WHERE id = p_exception;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'decide_program_age_exception',
    request_data, jsonb_build_object('exceptionId', p_exception, 'state', next_state, 'revision', e.revision + 1));
  RETURN becomuna_auth.program_age_exception_json(p_exception);
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.decide_program_age_exception(uuid,text,uuid,uuid,integer,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_program_age_exception(uuid,text,uuid,uuid,integer,text,text,uuid) TO becomuna_app;

-- The organization's age exceptions the actor may request or decide,
-- requested first, then the most recent.
CREATE FUNCTION becomuna_auth.list_program_age_exceptions(
  p_session uuid, p_digest text, p_organization uuid, p_class uuid, p_state text
) RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  RETURN QUERY
  SELECT becomuna_auth.program_age_exception_json(e.id)
  FROM program_age_exceptions e
  WHERE e.organization_id = p_organization
    AND (p_class IS NULL OR e.class_id = p_class)
    AND (p_state IS NULL OR e.state = p_state)
    AND (becomuna_auth.program_exception_may_request(e.class_id)
      OR becomuna_auth.program_exception_may_decide(e.class_id))
  ORDER BY (e.state = 'requested') DESC, e.requested_at DESC, e.id
  LIMIT 200;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.list_program_age_exceptions(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_program_age_exceptions(uuid,text,uuid,uuid,text) TO becomuna_app;

-- Every enrollment path: a pending or active class enrollment in a class of
-- a configured program satisfies its audience and credit answers when it is
-- placed, moved to another class or changes credit mode. A learner outside
-- the audience is admitted by an approved exception for that class while
-- the program allows exceptions.
CREATE OR REPLACE FUNCTION becomuna_auth.enforce_program_audience()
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
  IF verdict = 'ineligible' AND s.age_exceptions_allowed AND EXISTS (
    SELECT 1 FROM program_age_exceptions e
    WHERE e.class_id = NEW.class_id AND e.person_id = NEW.person_id AND e.state = 'approved'
  ) THEN
    verdict := 'eligible';
  END IF;
  IF verdict = 'birth_date_required' THEN
    RAISE EXCEPTION 'program audience requires a recorded birth date' USING ERRCODE = 'check_violation';
  ELSIF verdict = 'ineligible' THEN
    RAISE EXCEPTION 'learner is not eligible for the program audience' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_program_audience() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. Credential issuers.
-- ---------------------------------------------------------------------------

-- Internal: the organizations that may issue an organization's credentials:
-- itself and those it has an accepted, current relationship with.
CREATE FUNCTION becomuna_auth.program_issuer_organizations(p_organization uuid)
RETURNS TABLE(organization_id uuid, related boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_organization, false
  UNION
  SELECT other.organization_id, true
  FROM entity_refs mine
  JOIN relationships r ON (r.source_id = mine.id OR r.target_id = mine.id)
  JOIN entity_refs other ON other.id = CASE WHEN r.source_id = mine.id THEN r.target_id ELSE r.source_id END
  JOIN organizations o ON o.id = other.organization_id
  WHERE mine.organization_id = p_organization AND mine.kind = 'organization'
    AND other.kind = 'organization' AND other.organization_id <> p_organization
    AND r.state = 'accepted' AND r.valid_from <= now() AND (r.valid_to IS NULL OR r.valid_to > now())
    AND o.status = 'active'
$$;
REVOKE ALL ON FUNCTION becomuna_auth.program_issuer_organizations(uuid) FROM PUBLIC;

-- The organizations a program author may name as a credential's issuer.
CREATE FUNCTION becomuna_auth.list_program_issuers(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE(organization_id uuid, name text, related boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  RETURN QUERY
  SELECT DISTINCT ON (o.id) o.id, o.name, i.related
  FROM becomuna_auth.program_issuer_organizations(p_organization) i
  JOIN organizations o ON o.id = i.organization_id
  ORDER BY o.id, i.related;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.list_program_issuers(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_program_issuers(uuid,text,uuid) TO becomuna_app;

-- Every path: a credential's issuer organization is one its program's
-- organization may name.
CREATE FUNCTION becomuna_auth.enforce_program_credential_issuer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE owner uuid;
BEGIN
  IF NEW.issuer_organization_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT s.organization_id INTO owner FROM program_version_settings s
  WHERE s.program_version_id = NEW.program_version_id;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.program_issuer_organizations(owner) i
    WHERE i.organization_id = NEW.issuer_organization_id
  ) THEN
    RAISE EXCEPTION 'credential issuer is not available to the program' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_program_credential_issuer() FROM PUBLIC;

CREATE TRIGGER program_version_credentials_issuer
  BEFORE INSERT OR UPDATE OF issuer_organization_id, program_version_id ON public.program_version_credentials
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enforce_program_credential_issuer();

-- ---------------------------------------------------------------------------
-- 4. Workforce certificate, revision 2: adults, older teens by exception.
-- ---------------------------------------------------------------------------
DO $workforce$
DECLARE
  blueprint uuid := md5('becomuna:program-blueprint:workforce_certificate')::uuid;
  previous jsonb;
BEGIN
  SELECT settings INTO previous FROM program_blueprint_versions
  WHERE blueprint_id = blueprint AND revision = 1;
  IF previous IS NULL THEN
    RAISE EXCEPTION 'workforce certificate blueprint is missing';
  END IF;
  UPDATE program_blueprint_versions SET state = 'retired' WHERE blueprint_id = blueprint AND revision = 1;
  INSERT INTO program_blueprint_versions(id, blueprint_id, revision, state, settings, published_at)
  VALUES (md5('becomuna:program-blueprint:workforce_certificate:2')::uuid, blueprint, 2, 'published',
    jsonb_set(jsonb_set(previous #- '{fields,minorBasis}' #- '{fields,minorBands}',
      '{fields,audience}', '{"kind":"defaulted","value":"adults"}'),
      '{fields,ageExceptionsAllowed}', '{"kind":"defaulted","value":true}'),
    clock_timestamp());
  UPDATE program_blueprints SET summary = 'Preparation for an industry certification, for adults; older teens by approved exception.'
  WHERE id = blueprint;
END
$workforce$;
