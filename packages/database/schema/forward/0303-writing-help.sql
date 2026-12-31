-- 0303-writing-help: help with writing, inside the forms staff already use.
--
-- 1. writing_help_requests is one row per draft someone asked for: who asked,
--    what kind of text and record, how it went, and the draft that came back.
--    What was sent is never kept, only its digest.
-- 2. A request is reserved, claimed with its exact operation before the
--    provider is called, and then completed, failed or left uncertain, as a
--    Launch Studio reply is (0147). Nothing here saves or publishes anything:
--    the person puts a draft in their own form and saves that form.
-- 3. Only someone who may already write that text may ask. One at a time, at
--    most 40 a day for one person and 200 for one organization.
-- 4. Nothing is sent that names a learner, an applicant or a guardian of the
--    organization. Launch Studio asks the same before it sends a message.
-- Adds one table and functions. No stored row or existing function changes.

CREATE TABLE public.writing_help_requests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  kind text NOT NULL,
  subject_id uuid,
  input_digest text NOT NULL,
  state text NOT NULL DEFAULT 'pending',
  operation_key text,
  request_digest text,
  provider text,
  model text,
  result jsonb,
  artifact_digest text,
  input_tokens integer,
  output_tokens integer,
  failure text,
  settled_at timestamptz,
  CONSTRAINT writing_help_requests_operation_key_key UNIQUE (operation_key),
  CONSTRAINT writing_help_requests_kind_check CHECK (kind IN ('program','lesson_plan','website','document')),
  CONSTRAINT writing_help_requests_state_check CHECK (state IN ('pending','submitted','completed','failed','uncertain')),
  CONSTRAINT writing_help_requests_subject_check CHECK (kind = 'program' OR subject_id IS NOT NULL),
  CONSTRAINT writing_help_requests_digest_check CHECK (input_digest ~ '^[a-f0-9]{64}$'
    AND (request_digest IS NULL OR request_digest ~ '^[a-f0-9]{64}$')
    AND (artifact_digest IS NULL OR artifact_digest ~ '^[a-f0-9]{64}$')),
  CONSTRAINT writing_help_requests_dispatch_check CHECK (num_nonnulls(operation_key, request_digest, provider, model) IN (0, 4)
    AND (state NOT IN ('submitted','completed') OR operation_key IS NOT NULL)),
  CONSTRAINT writing_help_requests_settled_check CHECK ((state IN ('pending','submitted')) = (settled_at IS NULL)
    AND (state = 'completed') = (result IS NOT NULL) AND (state = 'completed') = (artifact_digest IS NOT NULL)
    AND (state IN ('failed','uncertain')) = (failure IS NOT NULL) AND (failure IS NULL OR failure ~ '^[a-z_]{1,60}$')),
  CONSTRAINT writing_help_requests_tokens_check CHECK (coalesce(input_tokens, 0) >= 0 AND coalesce(output_tokens, 0) >= 0)
);
COMMENT ON TABLE public.writing_help_requests IS 'A draft a member of staff asked for while writing, how it went and what came back';
CREATE INDEX writing_help_requests_organization_idx ON public.writing_help_requests (organization_id, created_at);
CREATE INDEX writing_help_requests_actor_idx ON public.writing_help_requests (actor_id, created_at);
ALTER TABLE public.writing_help_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.writing_help_requests FROM PUBLIC, becomuna_app;

-- Lowercase words with one space between and around them, so a name is found
-- whatever stands next to it and never inside another word.
CREATE FUNCTION becomuna_auth.plain_words(p_text text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT ' ' || btrim(regexp_replace(lower(coalesce(p_text, '')), '[^[:alnum:]]+', ' ', 'g')) || ' '
$$;

-- For each text, whether it gives the full name of someone the organization
-- teaches, has an application or enquiry from, or of their guardian or child.
CREATE FUNCTION becomuna_auth.texts_naming_a_learner(p_organization uuid, p_texts text[])
RETURNS boolean[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH runs AS MATERIALIZED (
    SELECT d.id FROM operations o JOIN deployments d ON d.operation_id = o.id WHERE o.operator_id = p_organization
  ), learners AS MATERIALIZED (
    SELECT e.person_id FROM runs r JOIN enrollments e ON e.deployment_id = r.id
    UNION SELECT a.person_id FROM runs r JOIN applications a ON a.deployment_id = r.id
    UNION SELECT p.person_id FROM prospects p WHERE p.owner_id = p_organization AND p.person_id IS NOT NULL
  ), family AS MATERIALIZED (
    SELECT person_id FROM learners
    UNION SELECT g.guardian_id FROM learners l JOIN guardian_authorities g ON g.dependent_id = l.person_id
    UNION SELECT g.dependent_id FROM learners l JOIN guardian_authorities g ON g.guardian_id = l.person_id
    UNION SELECT r.related_person_id FROM learners l JOIN person_relationships r ON r.person_id = l.person_id
    UNION SELECT r.person_id FROM learners l JOIN person_relationships r ON r.related_person_id = l.person_id
  ), names AS MATERIALIZED (
    SELECT DISTINCT becomuna_auth.plain_words(n.name) AS name FROM family f JOIN persons p ON p.id = f.person_id
    CROSS JOIN LATERAL (VALUES (p.given_name || ' ' || p.family_name), (p.family_name || ' ' || p.given_name),
      (p.preferred_name || ' ' || p.family_name)) n(name)
  ), texts AS MATERIALIZED (
    SELECT t.position, becomuna_auth.plain_words(t.text) AS text FROM unnest(p_texts) WITH ORDINALITY t(text, position)
  )
  SELECT coalesce(array_agg(EXISTS (SELECT 1 FROM names n WHERE btrim(n.name) <> '' AND strpos(t.text, n.name) > 0)
    ORDER BY t.position), '{}') FROM texts t
$$;

-- Which texts of a launch conversation may not go to the assistant, for the
-- people who may write in that launch. It says that someone is named, not who.
CREATE FUNCTION becomuna_auth.launch_texts_naming_a_learner(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid, p_texts text[]
) RETURNS boolean[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.launch_workspace_scope(p_organization, p_operation, p_site, p_launch);
  RETURN becomuna_auth.texts_naming_a_learner(p_organization, p_texts);
END $$;

-- The person asking, when they may already write the text they ask about.
CREATE FUNCTION becomuna_auth.require_writing_help(
  p_session uuid, p_digest text, p_organization uuid, p_kind text, p_subject uuid, p_operation uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_allowed boolean := false;
BEGIN
  IF p_organization IS NULL
    OR p_organization IS DISTINCT FROM nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid THEN
    RAISE EXCEPTION 'writing help is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_kind = 'program' THEN
    PERFORM becomuna_auth.require_program_author(p_session, p_digest, p_organization);
    v_allowed := p_subject IS NULL OR EXISTS (SELECT 1 FROM programs p WHERE p.id = p_subject AND p.publisher_id = p_organization);
  ELSIF p_kind = 'lesson_plan' THEN
    v_allowed := becomuna_auth.actor_teaches_class(p_subject) AND EXISTS (SELECT 1 FROM classes c
      JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id
      WHERE c.id = p_subject AND o.operator_id = p_organization);
  ELSIF p_kind = 'website' THEN
    PERFORM becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_subject);
    v_allowed := true;
  ELSIF p_kind = 'document' THEN
    v_allowed := EXISTS (SELECT 1 FROM becomuna_auth.openable_document_versions(p_session, p_digest, NULL) v
      WHERE v.version_id = p_subject AND v.organization_id = p_organization);
  END IF;
  IF NOT coalesce(v_allowed, false) THEN
    RAISE EXCEPTION 'writing help is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

-- How many more drafts the person may ask for in the organization they are
-- working in, and nothing about anyone else.
CREATE FUNCTION becomuna_auth.writing_help_left(p_session uuid, p_digest text, p_organization uuid)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF p_organization IS NULL
    OR p_organization IS DISTINCT FROM nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid THEN
    RAISE EXCEPTION 'writing help is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (SELECT greatest(0, least(40 - count(*) FILTER (WHERE r.actor_id = v_actor), 200 - count(*)))::integer
    FROM writing_help_requests r WHERE r.organization_id = p_organization AND r.created_at > clock_timestamp() - interval '24 hours');
END $$;

-- The stored text of a document the person may open, for reading it once.
CREATE FUNCTION becomuna_auth.writing_help_document(p_session uuid, p_digest text, p_organization uuid, p_version uuid)
RETURNS TABLE(title text, revision integer, file_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_writing_help(p_session, p_digest, p_organization, 'document', p_version, NULL);
  RETURN QUERY SELECT v.title, v.revision, v.file_id, v.organization_id, v.content_type, v.byte_size, v.sha256
    FROM becomuna_auth.openable_document_versions(p_session, p_digest, NULL) v WHERE v.version_id = p_version LIMIT 1;
END $$;

-- Reserves one draft. Asking again with the same request returns how it went.
-- A text that names a learner is refused here, counts as a request and is
-- never sent.
CREATE FUNCTION becomuna_auth.reserve_writing_help(
  p_session uuid, p_digest text, p_id uuid, p_organization uuid, p_kind text, p_subject uuid, p_operation uuid,
  p_input_digest text, p_text text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_writing_help(p_session, p_digest, p_organization, p_kind, p_subject, p_operation);
  v_now writing_help_requests%ROWTYPE; v_named boolean;
BEGIN
  -- Counts and the one-at-a-time rule are read under this lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('writing-help:' || p_organization::text, 0));
  SELECT * INTO v_now FROM writing_help_requests r WHERE r.id = p_id;
  IF FOUND THEN
    IF v_now.actor_id <> v_actor OR v_now.organization_id <> p_organization OR v_now.input_digest <> p_input_digest THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN false;
  END IF;
  UPDATE writing_help_requests r SET state = 'uncertain', failure = 'reservation_expired', settled_at = clock_timestamp()
  WHERE r.actor_id = v_actor AND r.state IN ('pending','submitted') AND r.created_at <= clock_timestamp() - interval '5 minutes';
  IF EXISTS (SELECT 1 FROM writing_help_requests r WHERE r.actor_id = v_actor AND r.state IN ('pending','submitted')) THEN
    RAISE EXCEPTION 'writing help is already working' USING ERRCODE = 'serialization_failure';
  END IF;
  IF becomuna_auth.writing_help_left(p_session, p_digest, p_organization) = 0 THEN
    RAISE EXCEPTION 'writing help daily limit reached' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_named := (becomuna_auth.texts_naming_a_learner(p_organization, ARRAY[p_text]))[1];
  INSERT INTO writing_help_requests(id, organization_id, actor_id, kind, subject_id, input_digest, state, failure, settled_at)
  VALUES (p_id, p_organization, v_actor, p_kind, p_subject, p_input_digest,
    CASE WHEN v_named THEN 'failed' ELSE 'pending' END, CASE WHEN v_named THEN 'names_a_person' END,
    CASE WHEN v_named THEN clock_timestamp() END);
  RETURN NOT v_named;
END $$;

-- The asker's own request, held for the command that moves it on.
CREATE FUNCTION becomuna_auth.own_writing_help(p_session uuid, p_digest text, p_id uuid)
RETURNS public.writing_help_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_row writing_help_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM writing_help_requests r WHERE r.id = p_id AND r.actor_id = v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'writing help request not found' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN v_row;
END $$;

-- Pins the exact operation before the provider is called. False when the
-- request already left pending, so it is never sent twice.
CREATE FUNCTION becomuna_auth.claim_writing_help(
  p_session uuid, p_digest text, p_id uuid, p_operation_key text, p_request_digest text, p_provider text, p_model text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row writing_help_requests%ROWTYPE := becomuna_auth.own_writing_help(p_session, p_digest, p_id);
BEGIN
  IF v_row.state <> 'pending' OR v_row.created_at <= clock_timestamp() - interval '5 minutes' THEN RETURN false; END IF;
  UPDATE writing_help_requests r SET state = 'submitted', operation_key = p_operation_key, request_digest = p_request_digest,
    provider = p_provider, model = p_model WHERE r.id = p_id;
  RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.complete_writing_help(
  p_session uuid, p_digest text, p_id uuid, p_operation_key text, p_result jsonb, p_artifact_digest text,
  p_input_tokens integer, p_output_tokens integer
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row writing_help_requests%ROWTYPE := becomuna_auth.own_writing_help(p_session, p_digest, p_id);
BEGIN
  IF v_row.state = 'completed' AND v_row.operation_key = p_operation_key AND v_row.artifact_digest = p_artifact_digest THEN RETURN; END IF;
  IF v_row.state <> 'submitted' OR v_row.operation_key IS DISTINCT FROM p_operation_key THEN
    RAISE EXCEPTION 'writing help request is not awaiting a draft' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_result IS NULL OR jsonb_typeof(p_result) <> 'object' OR octet_length(p_result::text) > 200000 THEN
    RAISE EXCEPTION 'writing help result is invalid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE writing_help_requests r SET state = 'completed', result = p_result, artifact_digest = p_artifact_digest,
    input_tokens = p_input_tokens, output_tokens = p_output_tokens, settled_at = clock_timestamp() WHERE r.id = p_id;
END $$;

CREATE FUNCTION becomuna_auth.settle_writing_help(p_session uuid, p_digest text, p_id uuid, p_state text, p_failure text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row writing_help_requests%ROWTYPE := becomuna_auth.own_writing_help(p_session, p_digest, p_id);
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('failed','uncertain') THEN
    RAISE EXCEPTION 'writing help outcome is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF v_row.state NOT IN ('pending','submitted') THEN RETURN; END IF;
  UPDATE writing_help_requests r SET state = p_state, failure = p_failure, settled_at = clock_timestamp() WHERE r.id = p_id;
END $$;

CREATE FUNCTION becomuna_auth.read_writing_help(p_session uuid, p_digest text, p_organization uuid, p_id uuid)
RETURNS TABLE(id uuid, state text, failure text, result jsonb, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY SELECT r.id, r.state, r.failure, r.result, r.created_at FROM writing_help_requests r
    WHERE r.id = p_id AND r.actor_id = v_actor AND r.organization_id = p_organization;
END $$;

DO $privileges$
DECLARE routine record;
BEGIN
  FOR routine IN SELECT p.oid::regprocedure AS signature, p.proname::text AS name FROM pg_proc p
    WHERE p.pronamespace = 'becomuna_auth'::regnamespace AND p.proname::text = ANY (ARRAY[
      'plain_words','texts_naming_a_learner','require_writing_help','own_writing_help','launch_texts_naming_a_learner',
      'writing_help_left','writing_help_document','reserve_writing_help','claim_writing_help','complete_writing_help',
      'settle_writing_help','read_writing_help']) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, becomuna_app', routine.signature);
    IF routine.name <> ALL (ARRAY['plain_words','texts_naming_a_learner','require_writing_help','own_writing_help']) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app', routine.signature);
    END IF;
  END LOOP;
END $privileges$;
