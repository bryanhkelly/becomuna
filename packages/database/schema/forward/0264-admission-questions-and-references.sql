-- What a program asks its applicants beyond the shared details, and references
-- from people who know them, such as a pastor. A program had one fixed set of
-- answers, and a reference could only be uploaded by the applicant.

-- ---------------------------------------------------------------------------
-- 1. What a program asks for.
-- ---------------------------------------------------------------------------

CREATE TABLE public.admission_requirements (
  deployment_id uuid PRIMARY KEY REFERENCES public.deployments(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL,
  references_required integer NOT NULL,
  reference_guidance text,
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL,
  CONSTRAINT admission_requirements_revision_check CHECK (revision >= 1),
  CONSTRAINT admission_requirements_references_check CHECK (references_required BETWEEN 0 AND 5),
  CONSTRAINT admission_requirements_guidance_check CHECK (length(reference_guidance) BETWEEN 1 AND 1000)
);

-- A question that changes meaning is retired and asked anew, so an answer
-- always stays beside the words it answered.
CREATE TABLE public.admission_questions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  position integer NOT NULL,
  prompt text NOT NULL,
  kind text NOT NULL,
  options text[] NOT NULL,
  required boolean NOT NULL,
  retired_at timestamptz,
  CONSTRAINT admission_questions_prompt_check CHECK (prompt = btrim(prompt) AND length(prompt) BETWEEN 1 AND 500),
  CONSTRAINT admission_questions_kind_check CHECK (kind IN ('short', 'long', 'choice')),
  CONSTRAINT admission_questions_options_check CHECK ((kind = 'choice') = (cardinality(options) >= 2) AND cardinality(options) <= 30)
);
CREATE INDEX ix_admission_questions_deployment_id ON public.admission_questions(deployment_id);

CREATE TABLE public.application_question_answers (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  question_id uuid NOT NULL REFERENCES public.admission_questions(id),
  answer text NOT NULL,
  UNIQUE (application_id, question_id),
  CONSTRAINT application_question_answers_answer_check CHECK (length(answer) BETWEEN 1 AND 4000)
);
CREATE INDEX ix_application_question_answers_question_id ON public.application_question_answers(question_id);

CREATE TABLE public.application_references (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  application_id uuid NOT NULL REFERENCES public.applications(id),
  name text NOT NULL,
  email text NOT NULL,
  relationship text NOT NULL,
  access_token uuid NOT NULL UNIQUE,
  requested_by uuid NOT NULL REFERENCES public.persons(id),
  requested_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'requested',
  responded_at timestamptz,
  respondent_name text,
  respondent_role text,
  known_for text,
  recommendation text,
  statement text,
  CONSTRAINT application_references_name_check CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 160),
  CONSTRAINT application_references_email_check CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  CONSTRAINT application_references_relationship_check CHECK (
    relationship IN ('pastor', 'church_leader', 'teacher', 'employer', 'other')),
  CONSTRAINT application_references_state_check CHECK (
    state IN ('requested', 'received', 'declined', 'withdrawn')
    AND (state IN ('received', 'declined')) = (responded_at IS NOT NULL)),
  CONSTRAINT application_references_content_check CHECK (
    num_nonnulls(respondent_name, respondent_role, known_for, recommendation, statement) IN (0, 5)
    AND (num_nonnulls(respondent_name, respondent_role, known_for, recommendation, statement) = 5) = (state = 'received')),
  CONSTRAINT application_references_recommendation_check CHECK (
    recommendation IN ('strongly', 'yes', 'with_reservations', 'no')),
  CONSTRAINT application_references_lengths CHECK (
    length(respondent_name) BETWEEN 1 AND 160 AND length(respondent_role) BETWEEN 1 AND 200
    AND length(known_for) BETWEEN 1 AND 200 AND length(statement) BETWEEN 1 AND 6000)
);
CREATE INDEX ix_application_references_application_id ON public.application_references(application_id);
CREATE INDEX ix_application_references_requested_by ON public.application_references(requested_by, requested_at);

ALTER TABLE public.admission_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_question_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admission_requirements, public.admission_questions,
  public.application_question_answers, public.application_references FROM PUBLIC, becomuna_app;

-- For enrollment staff. A program that set nothing is at revision 0.
CREATE FUNCTION becomuna_auth.admission_requirements_readback(p_deployment uuid)
RETURNS TABLE (revision integer, references_required integer, reference_guidance text, questions jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(r.revision, 0), COALESCE(r.references_required, 0), r.reference_guidance,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'kind', q.kind,
       'options', to_jsonb(q.options), 'required', q.required) ORDER BY q.position), '[]'::jsonb)
     FROM admission_questions q WHERE q.deployment_id = d.id AND q.retired_at IS NULL)
  FROM deployments d LEFT JOIN admission_requirements r ON r.deployment_id = d.id
  WHERE d.id = p_deployment AND becomuna_auth.may_set_admission_levels(d.id)
$$;

-- Replaces the whole list. Answers already given stay with their applications.
CREATE FUNCTION becomuna_auth.set_admission_requirements(
  p_session uuid, p_digest text, p_deployment uuid, p_expected integer,
  p_questions jsonb, p_references integer, p_guidance text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_operation uuid; v_actor uuid; v_revision integer; v_guidance text := NULLIF(btrim(p_guidance), '');
  v_wanted jsonb; v_current jsonb; v_question jsonb; v_kept uuid; v_kept_ids uuid[] := '{}';
BEGIN
  SELECT d.operation_id INTO v_operation FROM deployments d WHERE d.id = p_deployment;
  IF v_operation IS NULL THEN
    RAISE EXCEPTION 'program access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, p_deployment, NULL, 'write_enrollment');
  IF p_questions IS NULL OR jsonb_typeof(p_questions) <> 'array' OR jsonb_array_length(p_questions) > 40
     OR p_references IS NULL OR p_references NOT BETWEEN 0 AND 5 OR length(v_guidance) > 1000 THEN
    RAISE EXCEPTION 'admission questions are not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('prompt', btrim(q->>'prompt'), 'kind', q->>'kind',
      'required', (q->>'required')::boolean, 'options', (
        SELECT COALESCE(jsonb_agg(btrim(o) ORDER BY k), '[]'::jsonb)
        FROM jsonb_array_elements_text(COALESCE(q->'options', '[]'::jsonb)) WITH ORDINALITY AS x(o, k))) ORDER BY n), '[]'::jsonb)
    INTO v_wanted FROM jsonb_array_elements(p_questions) WITH ORDINALITY AS u(q, n);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_wanted) q WHERE
      COALESCE(length(q->>'prompt'), 0) NOT BETWEEN 1 AND 500
      OR q->>'kind' IS NULL OR q->>'kind' NOT IN ('short', 'long', 'choice') OR q->>'required' IS NULL
      OR (q->>'kind' = 'choice') <> (jsonb_array_length(q->'options') >= 2)
      OR jsonb_array_length(q->'options') > 30
      OR (q->>'kind' <> 'choice' AND jsonb_array_length(q->'options') > 0)
      OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(q->'options') o WHERE length(o) NOT BETWEEN 1 AND 200)
      OR (SELECT count(DISTINCT lower(o)) FROM jsonb_array_elements_text(q->'options') o) <> jsonb_array_length(q->'options'))
    OR (SELECT count(DISTINCT lower(q->>'prompt')) FROM jsonb_array_elements(v_wanted) q) <> jsonb_array_length(v_wanted) THEN
    RAISE EXCEPTION 'admission questions are not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('admission-requirements:' || p_deployment::text, 0));
  SELECT r.revision INTO v_revision FROM admission_requirements r WHERE r.deployment_id = p_deployment;
  v_revision := COALESCE(v_revision, 0);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('prompt', q.prompt, 'kind', q.kind, 'required', q.required,
      'options', to_jsonb(q.options)) ORDER BY q.position), '[]'::jsonb)
    INTO v_current FROM admission_questions q WHERE q.deployment_id = p_deployment AND q.retired_at IS NULL;
  -- What is already stored is not stored twice, so a repeated save is safe.
  IF v_revision > 0 AND v_current = v_wanted AND EXISTS (SELECT 1 FROM admission_requirements r
      WHERE r.deployment_id = p_deployment AND r.references_required = p_references
        AND r.reference_guidance IS NOT DISTINCT FROM v_guidance) THEN
    RETURN v_revision;
  END IF;
  IF v_revision IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'admission questions revision conflict' USING ERRCODE = 'unique_violation';
  END IF;
  FOR v_question IN SELECT q || jsonb_build_object('n', n) FROM jsonb_array_elements(v_wanted) WITH ORDINALITY AS u(q, n) LOOP
    UPDATE admission_questions q SET position = (v_question->>'n')::integer, required = (v_question->>'required')::boolean
    WHERE q.deployment_id = p_deployment AND q.retired_at IS NULL AND q.prompt = v_question->>'prompt'
      AND q.kind = v_question->>'kind' AND to_jsonb(q.options) = v_question->'options'
    RETURNING q.id INTO v_kept;
    IF v_kept IS NULL THEN
      INSERT INTO admission_questions(id, deployment_id, position, prompt, kind, options, required)
      VALUES (gen_random_uuid(), p_deployment, (v_question->>'n')::integer, v_question->>'prompt', v_question->>'kind',
        ARRAY(SELECT jsonb_array_elements_text(v_question->'options')), (v_question->>'required')::boolean)
      RETURNING id INTO v_kept;
    END IF;
    v_kept_ids := v_kept_ids || v_kept;
  END LOOP;
  UPDATE admission_questions q SET retired_at = clock_timestamp()
  WHERE q.deployment_id = p_deployment AND q.retired_at IS NULL AND q.id <> ALL (v_kept_ids);
  INSERT INTO admission_requirements(deployment_id, revision, references_required, reference_guidance, updated_by, updated_at)
  VALUES (p_deployment, v_revision + 1, p_references, v_guidance, v_actor, clock_timestamp())
  ON CONFLICT (deployment_id) DO UPDATE SET revision = excluded.revision, references_required = excluded.references_required,
    reference_guidance = excluded.reference_guidance, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'admission_requirements.set', 'deployment', p_deployment,
    clock_timestamp(), jsonb_build_object('revision', v_revision + 1, 'questions', jsonb_array_length(v_wanted),
      'references', p_references));
  RETURN v_revision + 1;
END $$;

-- ---------------------------------------------------------------------------
-- 2. An application's answers.
-- ---------------------------------------------------------------------------

-- A draft shows what is asked now. Afterwards it shows what was asked when it
-- was submitted. An answer to a question no longer asked stays, marked so.
CREATE FUNCTION becomuna_auth.application_questions(p_application uuid)
RETURNS TABLE (question_id uuid, prompt text, kind text, options text[], required boolean, answer text, asked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT q.id, q.prompt, q.kind, q.options, q.required, x.answer, q.retired_at IS NULL
  FROM becomuna_auth.application_access(p_application) acc
  JOIN applications a ON a.id = acc.application_id
  JOIN admission_questions q ON q.deployment_id = acc.deployment_id
  LEFT JOIN application_question_answers x ON x.question_id = q.id AND x.application_id = acc.application_id
  WHERE x.id IS NOT NULL OR CASE WHEN acc.state = 'draft' THEN q.retired_at IS NULL
    ELSE q.created_at <= a.submitted_at AND (q.retired_at IS NULL OR q.retired_at > a.submitted_at) END
  ORDER BY q.retired_at IS NOT NULL, q.position, q.id
$$;

-- However an application is saved or submitted, the required answers are there.
CREATE FUNCTION becomuna_auth.require_application_answers(p_application uuid, p_deployment uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM admission_questions q
    WHERE q.deployment_id = p_deployment AND q.retired_at IS NULL AND q.required
      AND NOT EXISTS (SELECT 1 FROM application_question_answers x
        WHERE x.application_id = p_application AND x.question_id = q.id)) THEN
    RAISE EXCEPTION 'required application questions are not answered' USING ERRCODE = 'check_violation';
  END IF;
END $$;
CREATE FUNCTION becomuna_auth.require_answers_before_signature() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NEW.signed_at IS NOT NULL THEN
    PERFORM becomuna_auth.require_application_answers(a.id, a.deployment_id)
    FROM applications a WHERE a.id = NEW.application_id;
  END IF;
  RETURN NEW;
END $$;
-- A question added after the first submission is not asked of that application.
CREATE FUNCTION becomuna_auth.require_answers_before_submission() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NEW.state = 'submitted' AND (TG_OP = 'INSERT' OR OLD.state = 'draft') THEN
    PERFORM becomuna_auth.require_application_answers(NEW.id, NEW.deployment_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER application_submission_answers BEFORE INSERT OR UPDATE OF state
ON public.applications FOR EACH ROW EXECUTE FUNCTION becomuna_auth.require_answers_before_submission();
CREATE TRIGGER application_details_required_answers BEFORE INSERT OR UPDATE OF signed_at
ON public.application_details FOR EACH ROW EXECUTE FUNCTION becomuna_auth.require_answers_before_signature();

-- Saves the answers with the details, as one change under one signature.
CREATE FUNCTION becomuna_auth.save_application_with_answers(
  p_session uuid, p_digest text, p_application uuid, p_expected integer,
  p_year_level text, p_previous_school text, p_home_address text, p_contact_phone text,
  p_emergency_name text, p_emergency_phone text, p_message text,
  p_signed_name text, p_statement text, p_answers jsonb
) RETURNS TABLE (application_id uuid, revision integer, signed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE acc record; v_revision integer; v_changed boolean;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM applications a WHERE a.id = p_application AND a.state = 'draft' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application is not a draft' USING ERRCODE = 'check_violation';
  END IF;
  -- The questions cannot change between this check and the signature.
  PERFORM pg_advisory_xact_lock(hashtextextended('admission-requirements:' || acc.deployment_id::text, 0));
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'array' OR jsonb_array_length(p_answers) > 40
    OR (SELECT count(DISTINCT g->>'questionId') FROM jsonb_array_elements(p_answers) g) <> jsonb_array_length(p_answers) THEN
    RAISE EXCEPTION 'application answer is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_answers) g WHERE NOT EXISTS (
      SELECT 1 FROM admission_questions q WHERE q.id = (g->>'questionId')::uuid
        AND q.deployment_id = acc.deployment_id AND q.retired_at IS NULL)) THEN
    RAISE EXCEPTION 'application questions revision conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_answers) g
      JOIN admission_questions q ON q.id = (g->>'questionId')::uuid
      CROSS JOIN LATERAL (SELECT NULLIF(btrim(g->>'answer'), '') AS answer) given
      WHERE given.answer IS NOT NULL AND CASE q.kind
        WHEN 'choice' THEN given.answer <> ALL (q.options)
        WHEN 'short' THEN length(given.answer) > 300 ELSE length(given.answer) > 4000 END) THEN
    RAISE EXCEPTION 'application answer is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM admission_questions q
    LEFT JOIN application_question_answers x ON x.question_id = q.id AND x.application_id = p_application
    LEFT JOIN LATERAL (SELECT NULLIF(btrim(g->>'answer'), '') AS answer FROM jsonb_array_elements(p_answers) g
      WHERE (g->>'questionId')::uuid = q.id) given ON true
    WHERE q.deployment_id = acc.deployment_id AND q.retired_at IS NULL
      AND x.answer IS DISTINCT FROM given.answer) INTO v_changed;
  SELECT d.revision INTO v_revision FROM application_details d WHERE d.application_id = p_application FOR UPDATE;
  IF v_changed THEN
    IF COALESCE(v_revision, 0) IS DISTINCT FROM p_expected THEN
      RAISE EXCEPTION 'application details revision conflict' USING ERRCODE = 'unique_violation';
    END IF;
    DELETE FROM application_question_answers x USING admission_questions q
    WHERE x.application_id = p_application AND q.id = x.question_id AND q.retired_at IS NULL;
    INSERT INTO application_question_answers(id, application_id, question_id, answer)
    SELECT gen_random_uuid(), p_application, (g->>'questionId')::uuid, btrim(g->>'answer')
    FROM jsonb_array_elements(p_answers) g WHERE NULLIF(btrim(g->>'answer'), '') IS NOT NULL;
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.save_application_details(p_session, p_digest, p_application, p_expected,
    p_year_level, p_previous_school, p_home_address, p_contact_phone, p_emergency_name, p_emergency_phone,
    p_message, p_signed_name, p_statement);
END $$;

-- ---------------------------------------------------------------------------
-- 3. References. The person asked needs no account: an emailed link is enough.
-- ---------------------------------------------------------------------------

-- Reference email uses the delivery, retry and receipt path of guest email.
ALTER TABLE public.calendar_guest_deliveries ALTER COLUMN guest_id DROP NOT NULL,
  ADD COLUMN reference_id uuid REFERENCES public.application_references(id),
  ADD CONSTRAINT calendar_guest_deliveries_recipient_check CHECK (num_nonnulls(guest_id, reference_id) = 1),
  ADD CONSTRAINT calendar_guest_deliveries_reference_id_sequence_key UNIQUE (reference_id, sequence),
  DROP CONSTRAINT calendar_guest_deliveries_kind_allowed,
  ADD CONSTRAINT calendar_guest_deliveries_kind_allowed CHECK (
    kind IN ('invitation', 'update', 'cancellation', 'removal', 'reference_request', 'reference_reminder')
    AND (kind IN ('reference_request', 'reference_reminder')) = (reference_id IS NOT NULL));

-- An answer is still wanted: asked within 90 days, for an undecided application.
CREATE FUNCTION becomuna_auth.application_reference_open(p_reference uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM application_references r JOIN applications a ON a.id = r.application_id
    WHERE r.id = p_reference AND r.state = 'requested' AND r.requested_at > now() - interval '90 days'
      AND a.state IN ('draft', 'submitted', 'under_review'))
$$;

-- As 0197, and also false after a reference email bounced or was reported.
CREATE OR REPLACE FUNCTION becomuna_auth.calendar_guest_reachable(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_email NOT LIKE '%.demo'
    AND NOT EXISTS (SELECT 1 FROM public.calendar_guest_email_blocks b WHERE b.email = p_email)
    AND NOT EXISTS (
      SELECT 1 FROM public.contact_suppressions s
      WHERE s.channel = 'email' AND s.reason <> 'unsubscribed'
        AND lower(btrim(s.address)) = p_email)
    AND NOT EXISTS (
      SELECT 1 FROM public.calendar_guests g
      JOIN public.calendar_guest_deliveries d ON d.guest_id = g.id
      WHERE g.email = p_email AND d.state IN ('bounced', 'complained'))
    AND NOT EXISTS (
      SELECT 1 FROM public.application_references r
      JOIN public.calendar_guest_deliveries d ON d.reference_id = r.id
      WHERE r.email = p_email AND d.state IN ('bounced', 'complained'))
$$;

-- As 0197. The link in a reference email stops the same email.
CREATE OR REPLACE FUNCTION becomuna_auth.block_calendar_guest_email(p_token uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_email text;
BEGIN
  SELECT found.email INTO v_email FROM (
    SELECT g.email FROM calendar_guests g WHERE g.access_token = p_token
    UNION ALL SELECT r.email FROM application_references r WHERE r.access_token = p_token) found LIMIT 1;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO calendar_guest_email_blocks(id, email) VALUES (gen_random_uuid(), v_email)
  ON CONFLICT (email) DO NOTHING;
  RETURN true;
END $$;

-- As 0197, for a guest or for a person asked for a reference.
CREATE OR REPLACE FUNCTION becomuna_auth.begin_calendar_guest_delivery(p_delivery uuid, p_claim uuid, p_provider text)
RETURNS TABLE(attempt_id uuid, provider text, destination text, kind text, sequence integer,
  access_token uuid, content jsonb, idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery calendar_guest_deliveries%ROWTYPE; v_guest calendar_guests%ROWTYPE;
  v_reference application_references%ROWTYPE; v_email text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text; v_content jsonb;
BEGIN
  -- Guest first, as the commands that replace a waiting email lock it.
  SELECT g.* INTO v_guest FROM calendar_guests g
  JOIN calendar_guest_deliveries d ON d.guest_id = g.id WHERE d.id = p_delivery FOR UPDATE OF g;
  SELECT r.* INTO v_reference FROM application_references r
  JOIN calendar_guest_deliveries d ON d.reference_id = r.id WHERE d.id = p_delivery FOR UPDATE OF r;
  v_email := coalesce(v_guest.email, v_reference.email);
  SELECT d.* INTO v_delivery FROM calendar_guest_deliveries d WHERE d.id = p_delivery FOR UPDATE;
  IF NOT FOUND OR v_delivery.state <> 'queued' OR NOT EXISTS (
    SELECT 1 FROM domain_events e WHERE e.id = p_claim
      AND e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = p_delivery
      AND e.event_kind = 'calendar.guest_delivery.claimed' AND e.payload->>'provider' = p_provider
      AND (e.payload->>'expiresAt')::timestamptz >= clock_timestamp() + interval '35 seconds')
    OR EXISTS (
      SELECT 1 FROM domain_events e WHERE e.aggregate_type = 'calendar_guest_delivery'
        AND e.aggregate_id = p_delivery AND e.event_kind = 'calendar.guest_delivery.attempt_started'
        AND (e.payload->>'provider' <> p_provider OR e.payload->>'claimId' = p_claim::text)) THEN
    RETURN;
  END IF;
  SELECT count(*)::integer, min(e.occurred_at) INTO v_count, v_first
  FROM domain_events e WHERE e.aggregate_type = 'calendar_guest_delivery'
    AND e.aggregate_id = p_delivery AND e.event_kind = 'calendar.guest_delivery.attempt_started';
  v_content := v_delivery.content;
  IF v_content IS NULL AND v_reference.id IS NOT NULL THEN
    SELECT jsonb_build_object('applicantName', concat_ws(' ', p.given_name, p.family_name),
        'programName', dep.name, 'organizationName', org.name, 'refereeName', v_reference.name)
      INTO v_content
    FROM applications a JOIN persons p ON p.id = a.person_id
    JOIN deployments dep ON dep.id = a.deployment_id
    JOIN operations op ON op.id = dep.operation_id
    JOIN organizations org ON org.id = op.operator_id
    WHERE a.id = v_reference.application_id;
  ELSIF v_content IS NULL THEN
    SELECT jsonb_build_object('eventId', e.id, 'title', e.title,
        'preparedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'startsAt', to_char(e.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'endsAt', to_char(e.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'timezone', c.timezone, 'organizationName', o.name,
        'organizerName', becomuna_auth.calendar_person_name(
          coalesce(c.owner_person_id, i.organizer_person_id, v_guest.invited_by), c.operation_id))
      INTO v_content
    FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id
    LEFT JOIN operations op ON op.id = c.operation_id AND c.owner_person_id IS NULL
    LEFT JOIN organizations o ON o.id = op.operator_id
    LEFT JOIN interest_events i ON i.event_id = e.id
    WHERE e.id = v_guest.event_id;
  END IF;
  v_reason := CASE
    WHEN NOT becomuna_auth.calendar_guest_reachable(v_email) THEN 'no_destination'
    WHEN v_reference.id IS NOT NULL AND NOT becomuna_auth.application_reference_open(v_reference.id) THEN 'reference_closed'
    WHEN (v_content->>'endsAt')::timestamptz <= now() THEN 'event_ended'
  END;
  IF v_reason IS NOT NULL OR v_count >= 4 OR v_first <= now() - interval '20 hours' THEN
    UPDATE calendar_guest_deliveries d
      SET state = CASE WHEN v_reason IS NULL THEN 'failed' ELSE 'suppressed' END WHERE d.id = p_delivery;
    INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
    VALUES (gen_random_uuid(), 'calendar.guest_delivery.invalidated', 'calendar_guest_delivery', p_delivery, now(),
      jsonb_build_object('claimId', p_claim::text, 'reason', coalesce(v_reason, 'retry_exhausted')));
    RETURN;
  END IF;
  v_attempt := gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE calendar_guest_deliveries d SET state = 'unconfirmed', attempted_at = now(), content = v_content
  WHERE d.id = p_delivery;
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (v_attempt, 'calendar.guest_delivery.attempt_started', 'calendar_guest_delivery', p_delivery, now(),
    jsonb_build_object('claimId', p_claim::text, 'provider', p_provider, 'attemptNo', v_count + 1));
  RETURN QUERY SELECT v_attempt, p_provider, v_email, v_delivery.kind, v_delivery.sequence,
    coalesce(v_guest.access_token, v_reference.access_token), v_content, 'calendar-guest/' || p_delivery::text;
END $$;

-- The applicant sees who was asked and whether they answered. Only enrollment
-- staff who are not the applicant or their guardian read what was written.
CREATE FUNCTION becomuna_auth.application_references_readback(p_application uuid)
RETURNS TABLE (reference_id uuid, name text, email text, relationship text, state text, requested_at timestamptz,
  responded_at timestamptz, email_state text, may_remind boolean, open boolean,
  respondent_name text, respondent_role text, known_for text, recommendation text, statement text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, r.name, r.email, r.relationship, r.state, r.requested_at, r.responded_at,
    CASE WHEN last_email.state = 'queued' AND NOT becomuna_auth.calendar_guest_reachable(r.email) THEN 'not_delivered'
      WHEN last_email.state = 'queued' THEN 'queued'
      WHEN last_email.state IN ('unconfirmed', 'accepted', 'sent', 'delivered') THEN 'sent'
      ELSE 'not_delivered' END,
    becomuna_auth.application_reference_open(r.id) AND last_email.state <> 'queued'
      AND last_email.created_at <= now() - interval '3 days' AND last_email.sequence < 2
      AND becomuna_auth.calendar_guest_reachable(r.email),
    becomuna_auth.application_reference_open(r.id),
    CASE WHEN reads.statement THEN r.respondent_name END, CASE WHEN reads.statement THEN r.respondent_role END,
    CASE WHEN reads.statement THEN r.known_for END, CASE WHEN reads.statement THEN r.recommendation END,
    CASE WHEN reads.statement THEN r.statement END
  FROM becomuna_auth.application_access(p_application) acc
  CROSS JOIN LATERAL (SELECT acc.staff AND NOT acc.represents AS statement) reads
  JOIN application_references r ON r.application_id = acc.application_id
  LEFT JOIN LATERAL (SELECT d.state, d.created_at, d.sequence FROM calendar_guest_deliveries d
    WHERE d.reference_id = r.id ORDER BY d.sequence DESC LIMIT 1) last_email ON true
  WHERE r.state <> 'withdrawn'
  ORDER BY r.requested_at, r.id
$$;

CREATE FUNCTION becomuna_auth.application_reference_rules(p_application uuid)
RETURNS TABLE (references_required integer, may_request boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(r.references_required, 0), acc.state IN ('draft', 'submitted', 'under_review')
  FROM becomuna_auth.application_access(p_application) acc
  LEFT JOIN admission_requirements r ON r.deployment_id = acc.deployment_id
$$;

CREATE FUNCTION becomuna_auth.request_application_reference(
  p_session uuid, p_digest text, p_application uuid, p_reference uuid, p_name text, p_email text, p_relationship text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  acc record; v_existing application_references%ROWTYPE;
  v_name text := btrim(p_name); v_email text := lower(btrim(p_email));
BEGIN
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM applications a WHERE a.id = p_application FOR UPDATE;
  SELECT * INTO v_existing FROM application_references r WHERE r.id = p_reference;
  IF FOUND THEN
    IF v_existing.application_id = p_application AND v_existing.name = v_name AND v_existing.email = v_email
      AND v_existing.relationship = p_relationship THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'reference payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM applications a WHERE a.id = p_application AND a.state IN ('draft', 'submitted', 'under_review')) THEN
    RAISE EXCEPTION 'application is closed to references' USING ERRCODE = 'check_violation';
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 160 OR p_relationship IS NULL
    OR p_relationship NOT IN ('pastor', 'church_leader', 'teacher', 'employer', 'other')
    OR v_email IS NULL OR length(v_email) > 254
    OR v_email !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,63}$' THEN
    RAISE EXCEPTION 'reference details are not valid' USING ERRCODE = 'check_violation';
  END IF;
  -- Nobody writes their own reference.
  IF EXISTS (SELECT 1 FROM person_contacts pc WHERE pc.person_id IN (v_actor, acc.person_id)
      AND pc.kind = 'email' AND lower(btrim(pc.value)) = v_email) THEN
    RAISE EXCEPTION 'reference email is the applicant' USING ERRCODE = 'check_violation';
  END IF;
  -- A young applicant does not email people outside Becomuna alone.
  IF v_actor = acc.person_id AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT f.birth_date FROM person_operation_profiles f WHERE f.person_id = v_actor AND f.operation_id = acc.operation_id
        UNION ALL SELECT b.birth_date FROM declared_birth_dates b WHERE b.person_id = v_actor) known
      HAVING max(known.birth_date) <= current_date - interval '18 years') THEN
    RAISE EXCEPTION 'a reference needs an adult applicant' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM application_references r WHERE r.application_id = p_application
      AND r.email = v_email AND r.state <> 'withdrawn') THEN
    RAISE EXCEPTION 'this person was already asked' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('reference-requests:' || v_actor::text, 0));
  IF (SELECT count(*) FROM application_references r WHERE r.application_id = p_application) >= 10
    OR (SELECT count(*) FROM application_references r WHERE r.requested_by = v_actor
        AND r.requested_at > clock_timestamp() - interval '1 day') >= 50 THEN
    RAISE EXCEPTION 'reference limit reached' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO application_references(id, application_id, name, email, relationship, access_token, requested_by, requested_at)
  VALUES (p_reference, p_application, v_name, v_email, p_relationship, gen_random_uuid(), v_actor, clock_timestamp());
  INSERT INTO calendar_guest_deliveries(id, reference_id, kind, sequence, state)
  VALUES (gen_random_uuid(), p_reference, 'reference_request', 0, 'queued');
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'application_reference.requested', 'application', p_application,
    clock_timestamp(), jsonb_build_object('referenceId', p_reference));
  RETURN p_reference;
END $$;

-- One more email, at most twice and three days apart.
CREATE FUNCTION becomuna_auth.remind_application_reference(
  p_session uuid, p_digest text, p_application uuid, p_reference uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_line record;
BEGIN
  PERFORM 1 FROM application_references r WHERE r.id = p_reference AND r.application_id = p_application FOR UPDATE;
  SELECT * INTO v_line FROM becomuna_auth.application_references_readback(p_application) line WHERE line.reference_id = p_reference;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT v_line.may_remind THEN
    RAISE EXCEPTION 'a reminder cannot be sent now' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO calendar_guest_deliveries(id, reference_id, kind, sequence, state)
  SELECT gen_random_uuid(), p_reference, 'reference_reminder', max(d.sequence) + 1, 'queued'
  FROM calendar_guest_deliveries d WHERE d.reference_id = p_reference;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'application_reference.reminded', 'application', p_application,
    clock_timestamp(), jsonb_build_object('referenceId', p_reference));
  RETURN p_reference;
END $$;

-- Takes back a request nobody answered. Its link stops working.
CREATE FUNCTION becomuna_auth.withdraw_application_reference(
  p_session uuid, p_digest text, p_application uuid, p_reference uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_state text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.application_access(p_application)) THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT r.state INTO v_state FROM application_references r
  WHERE r.id = p_reference AND r.application_id = p_application FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'reference not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_state = 'withdrawn' THEN RETURN p_reference; END IF;
  IF v_state <> 'requested' THEN
    RAISE EXCEPTION 'this reference was already answered' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE application_references SET state = 'withdrawn' WHERE id = p_reference;
  UPDATE calendar_guest_deliveries d SET state = 'suppressed' WHERE d.reference_id = p_reference AND d.state = 'queued';
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'application_reference.withdrawn', 'application', p_application,
    clock_timestamp(), jsonb_build_object('referenceId', p_reference));
  RETURN p_reference;
END $$;

-- What the emailed link shows. It never repeats what was written.
CREATE FUNCTION becomuna_auth.application_reference_request(p_token uuid)
RETURNS TABLE (applicant_name text, program_name text, organization_name text, referee_name text,
  guidance text, state text, can_respond boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT concat_ws(' ', p.given_name, p.family_name), dep.name, org.name, r.name, x.reference_guidance, r.state,
    becomuna_auth.application_reference_open(r.id)
  FROM application_references r
  JOIN applications a ON a.id = r.application_id
  JOIN persons p ON p.id = a.person_id
  JOIN deployments dep ON dep.id = a.deployment_id
  JOIN operations op ON op.id = dep.operation_id
  JOIN organizations org ON org.id = op.operator_id
  LEFT JOIN admission_requirements x ON x.deployment_id = dep.id
  WHERE r.access_token = p_token AND r.state <> 'withdrawn' AND r.requested_at > now() - interval '120 days'
$$;

-- One answer for each request. Declining says nothing about the applicant.
CREATE FUNCTION becomuna_auth.answer_application_reference(
  p_token uuid, p_declined boolean, p_name text, p_role text, p_known_for text, p_recommendation text, p_statement text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_reference application_references%ROWTYPE; v_wanted application_references%ROWTYPE;
BEGIN
  SELECT * INTO v_reference FROM application_references r
  WHERE r.access_token = p_token AND r.state <> 'withdrawn' AND r.requested_at > now() - interval '120 days' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_declined IS NOT TRUE THEN
    v_wanted.respondent_name := btrim(p_name); v_wanted.respondent_role := btrim(p_role);
    v_wanted.known_for := btrim(p_known_for); v_wanted.statement := btrim(p_statement);
    IF COALESCE(length(v_wanted.respondent_name), 0) NOT BETWEEN 1 AND 160
      OR COALESCE(length(v_wanted.respondent_role), 0) NOT BETWEEN 1 AND 200
      OR COALESCE(length(v_wanted.known_for), 0) NOT BETWEEN 1 AND 200
      OR COALESCE(length(v_wanted.statement), 0) NOT BETWEEN 1 AND 6000
      OR p_recommendation IS NULL OR p_recommendation NOT IN ('strongly', 'yes', 'with_reservations', 'no') THEN
      RAISE EXCEPTION 'reference answer is not complete' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  -- The same answer sent again changes nothing.
  IF (p_declined IS TRUE AND v_reference.state = 'declined') OR (p_declined IS NOT TRUE AND v_reference.state = 'received'
      AND (v_reference.respondent_name, v_reference.respondent_role, v_reference.known_for, v_reference.recommendation, v_reference.statement)
        = (v_wanted.respondent_name, v_wanted.respondent_role, v_wanted.known_for, p_recommendation, v_wanted.statement)) THEN
    RETURN true;
  END IF;
  IF NOT becomuna_auth.application_reference_open(v_reference.id) THEN
    RAISE EXCEPTION 'this reference is closed' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE application_references SET responded_at = clock_timestamp(),
    state = CASE WHEN p_declined IS TRUE THEN 'declined' ELSE 'received' END,
    respondent_name = v_wanted.respondent_name, respondent_role = v_wanted.respondent_role,
    known_for = v_wanted.known_for, statement = v_wanted.statement,
    recommendation = CASE WHEN p_declined IS NOT TRUE THEN p_recommendation END
  WHERE id = v_reference.id;
  UPDATE calendar_guest_deliveries d SET state = 'suppressed' WHERE d.reference_id = v_reference.id AND d.state = 'queued';
  RETURN true;
END $$;

-- ---------------------------------------------------------------------------
-- 4. As 0234, with the references a program asks for.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.application_checklist(p_application uuid)
RETURNS TABLE (item text, status text, open_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH app AS (
    SELECT acc.*, offer.id AS offer_id, offer.state AS offer_state, offer.expires_at, latest.decision
      FROM becomuna_auth.application_access(p_application) acc
      LEFT JOIN LATERAL (
        SELECT ad.id, ad.decision FROM admission_decisions ad WHERE ad.application_id = acc.application_id
         ORDER BY ad.decided_at DESC, ad.id DESC LIMIT 1) latest ON true
      LEFT JOIN LATERAL (
        SELECT o.* FROM admission_offers o WHERE o.decision_id = latest.id ORDER BY o.created_at DESC LIMIT 1) offer ON true
  ), facts AS (
    SELECT app.*,
      EXISTS (SELECT 1 FROM person_operation_profiles f WHERE f.person_id = app.person_id
                 AND f.operation_id = app.operation_id AND f.birth_date IS NOT NULL) AS has_birth_date,
      EXISTS (SELECT 1 FROM application_details x WHERE x.application_id = app.application_id
                 AND x.signed_at IS NOT NULL) AS signed,
      (SELECT count(*)::integer FROM application_documents x WHERE x.application_id = app.application_id
          AND x.removed_at IS NULL AND x.review_state = 'rejected') AS rejected,
      (SELECT count(*)::integer FROM application_documents x WHERE x.application_id = app.application_id
          AND x.removed_at IS NULL AND x.scanned_at IS NOT NULL AND x.review_state = 'pending') AS unreviewed,
      (SELECT count(*)::integer FROM admission_application_review_items i WHERE i.application_id = app.application_id
          AND i.item_kind = 'information_request' AND i.state = 'open') AS questions,
      (SELECT count(*)::integer FROM admission_offer_conditions c WHERE c.offer_id = app.offer_id AND c.state = 'open') AS conditions,
      COALESCE((SELECT x.references_required FROM admission_requirements x
          WHERE x.deployment_id = app.deployment_id), 0) AS refs_required,
      (SELECT count(*)::integer FROM application_references x WHERE x.application_id = app.application_id
          AND x.state = 'received') AS refs_received,
      (SELECT count(*)::integer FROM application_references x WHERE x.application_id = app.application_id
          AND x.state = 'requested') AS refs_asked,
      EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.person_id = app.person_id
                 AND ce.deployment_id = app.deployment_id AND ce.state IN ('pending', 'active')) AS has_class
      FROM app
  )
  SELECT line.item, line.status, line.open_count
    FROM facts f CROSS JOIN LATERAL (VALUES
      (1, 'birth_date', CASE WHEN f.has_birth_date THEN 'done' ELSE 'todo' END, 0),
      (2, 'signature', CASE WHEN f.signed THEN 'done' WHEN f.state = 'draft' THEN 'todo' ELSE 'waiting' END, 0),
      (3, 'documents', CASE WHEN f.rejected > 0 THEN 'todo' WHEN f.unreviewed > 0 THEN 'waiting' ELSE 'done' END,
        CASE WHEN f.rejected > 0 THEN f.rejected ELSE f.unreviewed END),
      (10, 'references', CASE WHEN f.refs_received >= f.refs_required THEN 'done'
          WHEN f.refs_received + f.refs_asked >= f.refs_required THEN 'waiting' ELSE 'todo' END,
        greatest(0, f.refs_required - f.refs_received)),
      (4, 'submission', CASE WHEN f.state = 'draft' THEN 'todo' ELSE 'done' END, 0),
      (5, 'information', CASE WHEN f.questions > 0 THEN 'todo' ELSE 'done' END, f.questions),
      (6, 'decision', CASE WHEN f.decision IN ('admit', 'deny') THEN 'done' ELSE 'waiting' END, 0),
      (7, 'conditions', CASE WHEN f.conditions > 0 THEN 'todo' WHEN f.offer_id IS NULL THEN 'waiting' ELSE 'done' END, f.conditions),
      (8, 'offer', CASE WHEN f.offer_state = 'accepted' THEN 'done'
          WHEN f.offer_state = 'pending' AND (f.expires_at IS NULL OR f.expires_at > now()) THEN 'todo' ELSE 'waiting' END, 0),
      (9, 'class', CASE WHEN f.has_class THEN 'done' WHEN f.offer_state = 'accepted' THEN 'todo' ELSE 'waiting' END, 0)
    ) line(n, item, status, open_count)
   WHERE f.state <> 'withdrawn' AND f.decision IS DISTINCT FROM 'deny'
     AND (line.item <> 'references' OR f.refs_required > 0)
   ORDER BY CASE line.n WHEN 10 THEN 3.5 ELSE line.n END
$$;

REVOKE ALL ON FUNCTION becomuna_auth.admission_requirements_readback(uuid),
  becomuna_auth.set_admission_requirements(uuid, text, uuid, integer, jsonb, integer, text),
  becomuna_auth.application_questions(uuid),
  becomuna_auth.require_application_answers(uuid, uuid),
  becomuna_auth.require_answers_before_signature(),
  becomuna_auth.require_answers_before_submission(),
  becomuna_auth.save_application_with_answers(uuid, text, uuid, integer, text, text, text, text, text, text, text, text, text, jsonb),
  becomuna_auth.application_reference_open(uuid),
  becomuna_auth.application_references_readback(uuid),
  becomuna_auth.application_reference_rules(uuid),
  becomuna_auth.request_application_reference(uuid, text, uuid, uuid, text, text, text),
  becomuna_auth.remind_application_reference(uuid, text, uuid, uuid),
  becomuna_auth.withdraw_application_reference(uuid, text, uuid, uuid),
  becomuna_auth.application_reference_request(uuid),
  becomuna_auth.answer_application_reference(uuid, boolean, text, text, text, text, text)
FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_requirements_readback(uuid),
  becomuna_auth.set_admission_requirements(uuid, text, uuid, integer, jsonb, integer, text),
  becomuna_auth.application_questions(uuid),
  becomuna_auth.save_application_with_answers(uuid, text, uuid, integer, text, text, text, text, text, text, text, text, text, jsonb),
  becomuna_auth.application_references_readback(uuid),
  becomuna_auth.application_reference_rules(uuid),
  becomuna_auth.request_application_reference(uuid, text, uuid, uuid, text, text, text),
  becomuna_auth.remind_application_reference(uuid, text, uuid, uuid),
  becomuna_auth.withdraw_application_reference(uuid, text, uuid, uuid),
  becomuna_auth.application_reference_request(uuid),
  becomuna_auth.answer_application_reference(uuid, boolean, text, text, text, text, text)
TO becomuna_app;
