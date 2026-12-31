-- 0316-ask: questions a signed-in adult asks about their own Becomuna.
--
-- 1. ask_settings holds what platform administrators choose for Ask: the
--    provider, the model of each provider and whether children's details may be
--    sent. Every change is a new version, so who changed what, when and from
--    what stays on record. No key is stored here.
-- 2. ask_conversations and ask_turns keep what a person asked and was told until
--    they delete the conversation. ask_dispatches keeps each request to a
--    provider: which one, how long, how many tokens and what went wrong.
-- 3. A turn is reserved with the settings of that moment. Each request is
--    claimed before the provider is called and is never sent twice. Nothing here
--    changes any other record.
-- 4. Only adults may ask. Someone whose age is not known is asked for their
--    birth date; adulthood is never inferred.
-- 5. The person follows a question while it is answered and may stop it. Nothing
--    more is sent for a stopped question, and what comes back is not kept.
-- 6. The person rates an answer up or down, and may say why when it is down.
-- Adds four tables, one platform permission and functions. No stored row or
-- existing function changes.

CREATE TABLE public.ask_settings (
  id uuid PRIMARY KEY,
  version integer NOT NULL,
  provider text NOT NULL,
  models jsonb NOT NULL,
  child_details boolean NOT NULL,
  changed_by uuid REFERENCES public.persons(id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ask_settings_version_key UNIQUE (version),
  CONSTRAINT ask_settings_version_check CHECK (version >= 1 AND (version = 1 OR changed_by IS NOT NULL)),
  CONSTRAINT ask_settings_provider_check CHECK (provider ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT ask_settings_models_check CHECK (jsonb_typeof(models) = 'object' AND jsonb_typeof(models -> provider) = 'string')
);
COMMENT ON TABLE public.ask_settings IS 'What platform administrators chose for Ask, one row per change; the highest version applies';

CREATE TABLE public.ask_conversations (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES public.persons(id),
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ask_conversations_title_check CHECK (char_length(title) BETWEEN 1 AND 80)
);
COMMENT ON TABLE public.ask_conversations IS 'A conversation a person had with Ask, kept until they delete it';
CREATE INDEX ask_conversations_person_idx ON public.ask_conversations (person_id, last_asked_at);

CREATE TABLE public.ask_turns (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES public.ask_conversations(id),
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  question text NOT NULL,
  settings_id uuid NOT NULL REFERENCES public.ask_settings(id),
  provider text NOT NULL,
  model text NOT NULL,
  child_details boolean NOT NULL,
  state text NOT NULL DEFAULT 'pending',
  stage text NOT NULL DEFAULT 'understanding',
  failure text,
  answer jsonb,
  settled_at timestamptz,
  rating text,
  rating_reasons text[] NOT NULL DEFAULT '{}',
  rating_note text,
  rated_at timestamptz,
  CONSTRAINT ask_turns_conversation_id_position_key UNIQUE (conversation_id, position),
  CONSTRAINT ask_turns_position_check CHECK (position >= 1),
  CONSTRAINT ask_turns_question_check CHECK (char_length(question) BETWEEN 1 AND 2000),
  CONSTRAINT ask_turns_state_check CHECK (state IN ('pending','completed','failed','uncertain','stopped')),
  CONSTRAINT ask_turns_stage_check CHECK (stage IN ('understanding','work','calendar','learning','records','writing')),
  CONSTRAINT ask_turns_settled_check CHECK ((state = 'pending') = (settled_at IS NULL)
    AND (state = 'completed') = (answer IS NOT NULL) AND (state IN ('failed','uncertain')) = (failure IS NOT NULL)
    AND (failure IS NULL OR failure ~ '^[a-z_]{1,60}$')),
  CONSTRAINT ask_turns_rating_check CHECK ((rating IS NULL) = (rated_at IS NULL) AND (rating IS NULL OR (rating IN ('up','down') AND state = 'completed'))
    AND rating_reasons <@ ARRAY['wrong','incomplete','unhelpful'] AND (rating IS NOT DISTINCT FROM 'down' OR (cardinality(rating_reasons) = 0 AND rating_note IS NULL))
    AND (rating_note IS NULL OR char_length(rating_note) BETWEEN 1 AND 1000))
);
COMMENT ON TABLE public.ask_turns IS 'One question to Ask, the settings it was asked under and what came back';

CREATE TABLE public.ask_dispatches (
  id uuid PRIMARY KEY,
  turn_id uuid NOT NULL REFERENCES public.ask_turns(id),
  step text NOT NULL,
  operation_key text NOT NULL,
  request_digest text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  answered_model text,
  state text NOT NULL DEFAULT 'submitted',
  technical_failure text,
  artifact_digest text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz,
  CONSTRAINT ask_dispatches_turn_id_step_key UNIQUE (turn_id, step),
  CONSTRAINT ask_dispatches_operation_key_key UNIQUE (operation_key),
  CONSTRAINT ask_dispatches_step_check CHECK (step IN ('understand','answer')),
  CONSTRAINT ask_dispatches_state_check CHECK (state IN ('submitted','completed','failed','uncertain')),
  CONSTRAINT ask_dispatches_digest_check CHECK (request_digest ~ '^[a-f0-9]{64}$'
    AND (artifact_digest IS NULL OR artifact_digest ~ '^[a-f0-9]{64}$')),
  CONSTRAINT ask_dispatches_settled_check CHECK ((state = 'submitted') = (settled_at IS NULL)
    AND (state = 'completed') = (artifact_digest IS NOT NULL) AND (state IN ('failed','uncertain')) = (technical_failure IS NOT NULL)),
  CONSTRAINT ask_dispatches_tokens_check CHECK (coalesce(input_tokens, 0) >= 0 AND coalesce(output_tokens, 0) >= 0)
);
COMMENT ON TABLE public.ask_dispatches IS 'One request Ask sent to a provider: which, how long, how many tokens and what went wrong';

ALTER TABLE public.ask_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ask_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ask_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ask_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ask_settings, public.ask_conversations, public.ask_turns, public.ask_dispatches FROM PUBLIC, becomuna_app;

-- Children's details stay in Becomuna until a platform administrator allows them.
-- Gloo, with the model its own documentation names. Nobody has asked it anything yet.
INSERT INTO public.ask_settings(id, version, provider, models, child_details)
VALUES ('a5c00000-0000-4000-8000-000000000001', 1, 'gloo', '{"gloo":"gloo-anthropic-claude-sonnet-5.5"}', false);

DO $$
BEGIN
  PERFORM becomuna_auth.ensure_role_permission(
    becomuna_auth.ensure_role('platform_operator', 'Platform Super Administrator'), 'manage_ask_settings');
END $$;

CREATE FUNCTION becomuna_auth.current_ask_settings()
RETURNS public.ask_settings LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.* FROM ask_settings s ORDER BY s.version DESC LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.require_ask_administrator(p_session uuid, p_digest text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT becomuna_auth.actor_has_permission('manage_ask_settings') THEN
    RAISE EXCEPTION 'Ask settings access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

-- The latest versions, newest first: what applies, and what it was before.
CREATE FUNCTION becomuna_auth.read_ask_settings(p_session uuid, p_digest text)
RETURNS TABLE(version integer, provider text, models jsonb, child_details boolean, changed_at timestamptz, changed_by text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_ask_administrator(p_session, p_digest);
  RETURN QUERY SELECT s.version, s.provider, s.models, s.child_details, s.changed_at,
      nullif(concat_ws(' ', p.given_name, p.family_name), '')
    FROM ask_settings s LEFT JOIN persons p ON p.id = s.changed_by ORDER BY s.version DESC LIMIT 20;
END $$;

-- Adds a version. Sending the same change again after it was saved is answered
-- with that version, not refused.
CREATE FUNCTION becomuna_auth.save_ask_settings(
  p_session uuid, p_digest text, p_expected_version integer, p_provider text, p_models jsonb, p_child_details boolean
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_ask_administrator(p_session, p_digest);
  v_now ask_settings%ROWTYPE; v_id uuid := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ask-settings', 0));
  SELECT * INTO v_now FROM becomuna_auth.current_ask_settings();
  IF v_now.version IS DISTINCT FROM p_expected_version THEN
    IF v_now.version = p_expected_version + 1 AND v_now.changed_by = v_actor AND v_now.provider = p_provider
      AND v_now.models = p_models AND v_now.child_details = p_child_details THEN RETURN v_now.version; END IF;
    RAISE EXCEPTION 'Ask settings revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_models IS NULL OR jsonb_typeof(p_models) <> 'object' OR p_child_details IS NULL OR EXISTS (
    SELECT 1 FROM jsonb_each(p_models) m WHERE jsonb_typeof(m.value) <> 'string' OR (m.value #>> '{}') !~ '^[^[:space:]]{1,200}$'
  ) OR NOT coalesce(p_models ? p_provider, false) THEN
    RAISE EXCEPTION 'Ask settings are not valid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO ask_settings(id, version, provider, models, child_details, changed_by)
  VALUES (v_id, v_now.version + 1, p_provider, p_models, p_child_details, v_actor);
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'ask_settings.changed', 'ask_settings', v_id, clock_timestamp(), jsonb_build_object(
    'version', v_now.version + 1,
    'before', jsonb_build_object('provider', v_now.provider, 'models', v_now.models, 'childDetails', v_now.child_details),
    'after', jsonb_build_object('provider', p_provider, 'models', p_models, 'childDetails', p_child_details)));
  RETURN v_now.version + 1;
END $$;

-- Whether a birth date on file, and nothing against it, says this is an adult.
CREATE FUNCTION becomuna_auth.known_adult(p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT NOT becomuna_auth.credential_recipient_minor(p_person) AND (
    EXISTS (SELECT 1 FROM declared_birth_dates b WHERE b.person_id = p_person AND b.birth_date IS NOT NULL)
    OR EXISTS (SELECT 1 FROM guardian_declarations g WHERE g.dependent_id = p_person AND g.birth_date IS NOT NULL)
    OR EXISTS (SELECT 1 FROM person_operation_profiles p WHERE p.person_id = p_person AND p.birth_date IS NOT NULL))
$$;

-- Whether the signed-in person may use Ask, and the provider it would use now.
CREATE FUNCTION becomuna_auth.ask_status(p_session uuid, p_digest text)
RETURNS TABLE(access text, provider text, model text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY SELECT CASE WHEN becomuna_auth.credential_recipient_minor(v_actor) THEN 'minor'
      WHEN becomuna_auth.known_adult(v_actor) THEN 'adult' ELSE 'birth_date_needed' END, s.provider, s.models ->> s.provider
    FROM becomuna_auth.current_ask_settings() s;
END $$;

-- Of these people, the ones known to be adults. Everyone else is treated as a child.
CREATE FUNCTION becomuna_auth.ask_known_adults(p_session uuid, p_digest text, p_people uuid[])
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  RETURN QUERY SELECT DISTINCT x.id FROM unnest(p_people) x(id) WHERE becomuna_auth.known_adult(x.id);
END $$;

-- For each text, whether it names someone not known to be an adult: a child of
-- the person, someone on their People page, or a learner or applicant, or their
-- family, of the organization they work in or a class they teach. Full
-- names are found however they are typed, and so are the first names of the
-- person's own children. Anyone else's first name is found where it starts with a
-- capital, except a few that are also months or common words.
CREATE FUNCTION becomuna_auth.ask_texts_naming_a_child(p_session uuid, p_digest text, p_texts text[])
RETURNS boolean[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id', true), '')::uuid;
BEGIN
  RETURN (WITH runs AS MATERIALIZED (
    SELECT d.id FROM operations o JOIN deployments d ON d.operation_id = o.id WHERE o.operator_id = v_organization
    UNION SELECT c.deployment_id FROM class_staff_assignments a JOIN classes c ON c.id = a.class_id WHERE a.person_id = v_actor
  ), learners AS MATERIALIZED (
    SELECT e.person_id FROM runs r JOIN enrollments e ON e.deployment_id = r.id
    UNION SELECT a.person_id FROM runs r JOIN applications a ON a.deployment_id = r.id
    UNION SELECT p.person_id FROM prospects p WHERE p.owner_id = v_organization AND p.person_id IS NOT NULL
    UNION SELECT v_actor
  ), own AS MATERIALIZED (
    SELECT g.dependent_id AS person_id FROM guardian_authorities g WHERE g.guardian_id = v_actor
    UNION SELECT g.dependent_id FROM guardian_declarations g WHERE g.guardian_id = v_actor
  ), people AS MATERIALIZED (
    SELECT person_id FROM learners UNION SELECT person_id FROM own
    UNION SELECT m.person_id FROM becomuna_auth.my_people(1000) m
    UNION SELECT g.dependent_id FROM learners l JOIN guardian_authorities g ON g.guardian_id = l.person_id
    UNION SELECT r.related_person_id FROM learners l JOIN person_relationships r ON r.person_id = l.person_id
    UNION SELECT r.person_id FROM learners l JOIN person_relationships r ON r.related_person_id = l.person_id
  ), names AS MATERIALIZED (
    SELECT DISTINCT becomuna_auth.plain_words(n.name) AS name
    FROM people f JOIN persons p ON p.id = f.person_id
    CROSS JOIN LATERAL (VALUES (p.given_name || ' ' || p.family_name), (p.family_name || ' ' || p.given_name),
      (p.preferred_name || ' ' || p.family_name),
      (CASE WHEN f.person_id IN (SELECT o.person_id FROM own o) THEN p.given_name END),
      (CASE WHEN f.person_id IN (SELECT o.person_id FROM own o) THEN p.preferred_name END)) n(name)
    WHERE f.person_id <> v_actor AND NOT becomuna_auth.known_adult(f.person_id)
  ), first_names AS MATERIALIZED (
    SELECT DISTINCT becomuna_auth.plain_words(n.name) AS name
    FROM people f JOIN persons p ON p.id = f.person_id CROSS JOIN LATERAL (VALUES (p.given_name), (p.preferred_name)) n(name)
    WHERE f.person_id <> v_actor AND NOT becomuna_auth.known_adult(f.person_id)
      AND lower(btrim(n.name)) <> ALL (ARRAY['april','may','june','august','will'])
  ), texts AS MATERIALIZED (
    SELECT t.position, becomuna_auth.plain_words(t.text) AS text,
      -- Only the words that start with a capital, with the others marked.
      becomuna_auth.plain_words(regexp_replace(t.text, '\m[[:lower:]][[:alnum:]]*', '0', 'g')) AS capitals
    FROM unnest(p_texts) WITH ORDINALITY t(text, position)
  )
  SELECT coalesce(array_agg(EXISTS (SELECT 1 FROM names n WHERE btrim(n.name) <> '' AND strpos(t.text, n.name) > 0)
    OR EXISTS (SELECT 1 FROM first_names n WHERE btrim(n.name) <> '' AND strpos(t.capitals, n.name) > 0)
    ORDER BY t.position), '{}') FROM texts t);
END $$;

-- Reserves one question with the settings of this moment. Asking again with the
-- same request changes nothing and returns false.
CREATE FUNCTION becomuna_auth.reserve_ask_turn(
  p_session uuid, p_digest text, p_id uuid, p_conversation uuid, p_new boolean, p_question text
) RETURNS TABLE(reserved boolean, provider text, model text, child_details boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_settings ask_settings%ROWTYPE; v_access text;
BEGIN
  -- The one-at-a-time rule is read under this lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('ask:' || v_actor::text, 0));
  SELECT s.access INTO v_access FROM becomuna_auth.ask_status(p_session, p_digest) s;
  IF v_access = 'birth_date_needed' THEN
    RAISE EXCEPTION 'Ask needs a birth date' USING ERRCODE = 'insufficient_privilege';
  ELSIF v_access IS DISTINCT FROM 'adult' THEN
    RAISE EXCEPTION 'Ask is for adults' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM ask_turns t WHERE t.id = p_id) THEN
    IF NOT EXISTS (SELECT 1 FROM ask_turns t JOIN ask_conversations c ON c.id = t.conversation_id
      WHERE t.id = p_id AND c.person_id = v_actor AND c.id = p_conversation AND t.question = p_question) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT false, t.provider, t.model, t.child_details FROM ask_turns t WHERE t.id = p_id;
    RETURN;
  END IF;
  PERFORM becomuna_auth.expire_ask_turns(v_actor);
  IF EXISTS (SELECT 1 FROM ask_turns t JOIN ask_conversations c ON c.id = t.conversation_id
    WHERE c.person_id = v_actor AND t.state = 'pending') THEN
    RAISE EXCEPTION 'Ask is already answering' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_new THEN
    INSERT INTO ask_conversations(id, person_id, title)
    VALUES (p_conversation, v_actor, btrim(left(regexp_replace(btrim(p_question), '[[:space:]]+', ' ', 'g'), 80)));
  ELSE
    UPDATE ask_conversations c SET last_asked_at = clock_timestamp() WHERE c.id = p_conversation AND c.person_id = v_actor;
    IF NOT FOUND THEN RAISE EXCEPTION 'conversation not found' USING ERRCODE = 'insufficient_privilege'; END IF;
  END IF;
  SELECT * INTO v_settings FROM becomuna_auth.current_ask_settings();
  INSERT INTO ask_turns(id, conversation_id, position, question, settings_id, provider, model, child_details)
  SELECT p_id, p_conversation, coalesce(max(t.position), 0) + 1, p_question, v_settings.id, v_settings.provider,
    v_settings.models ->> v_settings.provider, v_settings.child_details
  FROM ask_turns t WHERE t.conversation_id = p_conversation;
  RETURN QUERY SELECT true, v_settings.provider, v_settings.models ->> v_settings.provider, v_settings.child_details;
END $$;

-- A question left behind by a stopped server frees the person after six
-- minutes. Whatever was sent stays uncertain and is never sent again.
CREATE FUNCTION becomuna_auth.expire_ask_turns(p_person uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH late AS (
    UPDATE ask_turns t SET state = 'uncertain', failure = 'reservation_expired', settled_at = clock_timestamp()
    FROM ask_conversations c WHERE c.id = t.conversation_id AND c.person_id = p_person AND t.state = 'pending'
      AND t.created_at <= clock_timestamp() - interval '6 minutes' RETURNING t.id
  )
  UPDATE ask_dispatches d SET state = 'uncertain', technical_failure = 'reservation_expired', settled_at = clock_timestamp()
  FROM late WHERE d.turn_id = late.id AND d.state = 'submitted'
$$;

-- The person's own turn, held for the command that moves it on.
CREATE FUNCTION becomuna_auth.own_ask_turn(p_session uuid, p_digest text, p_id uuid)
RETURNS public.ask_turns LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_row ask_turns%ROWTYPE;
BEGIN
  SELECT t.* INTO v_row FROM ask_turns t JOIN ask_conversations c ON c.id = t.conversation_id
    WHERE t.id = p_id AND c.person_id = v_actor FOR UPDATE OF t;
  IF NOT FOUND THEN RAISE EXCEPTION 'question not found' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN v_row;
END $$;

-- What was said before in this conversation, for the question being answered.
-- When children's details may not be sent, neither may a turn from when they could.
CREATE FUNCTION becomuna_auth.ask_history(p_session uuid, p_digest text, p_id uuid)
RETURNS TABLE(question text, answer jsonb) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_id);
BEGIN
  RETURN QUERY SELECT h.question, h.answer FROM (SELECT t.* FROM ask_turns t
      WHERE t.conversation_id = v_row.conversation_id AND t.position < v_row.position AND t.state = 'completed'
        AND (v_row.child_details OR NOT t.child_details)
      ORDER BY t.position DESC LIMIT 6) h ORDER BY h.position;
END $$;

-- Records a request before it is sent. False when it was already sent, the
-- question is settled or too old, or the provider is not the reserved one.
CREATE FUNCTION becomuna_auth.claim_ask_dispatch(
  p_session uuid, p_digest text, p_turn uuid, p_step text, p_operation_key text, p_request_digest text, p_provider text, p_model text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_turn);
BEGIN
  IF v_row.state <> 'pending' OR v_row.created_at <= clock_timestamp() - interval '6 minutes'
    OR v_row.provider <> p_provider OR v_row.model <> p_model
    OR EXISTS (SELECT 1 FROM ask_dispatches d WHERE d.turn_id = p_turn AND (d.step = p_step OR d.state <> 'completed'))
    OR (p_step = 'answer' AND NOT EXISTS (SELECT 1 FROM ask_dispatches d WHERE d.turn_id = p_turn AND d.step = 'understand')) THEN
    RETURN false;
  END IF;
  INSERT INTO ask_dispatches(id, turn_id, step, operation_key, request_digest, provider, model)
  VALUES (gen_random_uuid(), p_turn, p_step, p_operation_key, p_request_digest, p_provider, p_model);
  RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.settle_ask_dispatch(
  p_session uuid, p_digest text, p_turn uuid, p_step text, p_state text, p_technical_failure text,
  p_answered_model text, p_artifact_digest text, p_input_tokens integer, p_output_tokens integer
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.own_ask_turn(p_session, p_digest, p_turn);
  UPDATE ask_dispatches d SET state = p_state, technical_failure = p_technical_failure, answered_model = p_answered_model,
    artifact_digest = p_artifact_digest, input_tokens = p_input_tokens, output_tokens = p_output_tokens, settled_at = clock_timestamp()
  WHERE d.turn_id = p_turn AND d.step = p_step AND d.state = 'submitted';
END $$;

-- Notes what is being done for a question, for the person waiting. False when
-- they stopped it or it is settled, so nothing more is read or sent.
CREATE FUNCTION becomuna_auth.note_ask_stage(p_session uuid, p_digest text, p_id uuid, p_stage text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_id);
BEGIN
  IF v_row.state <> 'pending' THEN RETURN false; END IF;
  UPDATE ask_turns t SET stage = p_stage WHERE t.id = p_id;
  RETURN true;
END $$;

-- The one question of the person's that is being answered now, if any.
CREATE FUNCTION becomuna_auth.current_ask_turn(p_session uuid, p_digest text)
RETURNS TABLE(conversation_id uuid, turn_id uuid, stage text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY SELECT c.id, t.id, t.stage FROM ask_turns t JOIN ask_conversations c ON c.id = t.conversation_id
    WHERE c.person_id = v_actor AND t.state = 'pending' AND t.created_at > clock_timestamp() - interval '6 minutes';
END $$;

-- The person stops a question. One already settled stays as it is.
CREATE FUNCTION becomuna_auth.stop_ask_turn(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_id);
BEGIN
  UPDATE ask_turns t SET state = 'stopped', settled_at = clock_timestamp() WHERE t.id = p_id AND t.state = 'pending';
  RETURN v_row.conversation_id;
END $$;

CREATE FUNCTION becomuna_auth.complete_ask_turn(p_session uuid, p_digest text, p_id uuid, p_answer jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_id);
BEGIN
  IF v_row.state = 'stopped' THEN RETURN; END IF;
  IF v_row.state <> 'pending' OR NOT EXISTS (SELECT 1 FROM ask_dispatches d
    WHERE d.turn_id = p_id AND d.step = 'answer' AND d.state = 'completed') THEN
    RAISE EXCEPTION 'question is not awaiting an answer' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_answer IS NULL OR jsonb_typeof(p_answer) <> 'object' OR octet_length(p_answer::text) > 200000 THEN
    RAISE EXCEPTION 'answer is invalid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE ask_turns t SET state = 'completed', answer = p_answer, settled_at = clock_timestamp() WHERE t.id = p_id;
END $$;

CREATE FUNCTION becomuna_auth.settle_ask_turn(p_session uuid, p_digest text, p_id uuid, p_state text, p_failure text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_id);
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('failed','uncertain') THEN
    RAISE EXCEPTION 'question outcome is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF v_row.state <> 'pending' THEN RETURN; END IF;
  UPDATE ask_turns t SET state = p_state, failure = p_failure, settled_at = clock_timestamp() WHERE t.id = p_id;
END $$;

-- The person's conversations, latest first.
CREATE FUNCTION becomuna_auth.my_ask_conversations(p_session uuid, p_digest text, p_limit integer, p_after_at timestamptz, p_after_id uuid)
RETURNS TABLE(id uuid, title text, created_at timestamptz, last_asked_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY SELECT c.id, c.title, c.created_at, c.last_asked_at FROM ask_conversations c
    WHERE c.person_id = v_actor AND (p_after_id IS NULL OR (c.last_asked_at, c.id) < (p_after_at, p_after_id))
    ORDER BY c.last_asked_at DESC, c.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- One conversation of the person's, oldest question first: the last 100.
CREATE FUNCTION becomuna_auth.read_ask_conversation(p_session uuid, p_digest text, p_id uuid)
RETURNS TABLE(title text, turn_id uuid, question text, state text, stage text, failure text, answer jsonb, created_at timestamptz,
  rating text, rating_reasons text[], rating_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY SELECT x.title, x.id, x.question,
      CASE WHEN x.late THEN 'uncertain' ELSE x.state END, x.stage, CASE WHEN x.late THEN 'reservation_expired' ELSE x.failure END,
      x.answer, x.created_at, x.rating, x.rating_reasons, x.rating_note
    FROM (SELECT c.title, t.id, t.position, t.question, t.state, t.stage, t.failure, t.answer, t.created_at,
        t.rating, t.rating_reasons, t.rating_note,
        t.state = 'pending' AND t.created_at <= clock_timestamp() - interval '6 minutes' AS late
      FROM ask_conversations c JOIN ask_turns t ON t.conversation_id = c.id
      WHERE c.id = p_id AND c.person_id = v_actor ORDER BY t.position DESC LIMIT 100) x ORDER BY x.position;
END $$;

-- Deletes a conversation and everything kept about it.
CREATE FUNCTION becomuna_auth.delete_ask_conversation(p_session uuid, p_digest text, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ask:' || v_actor::text, 0));
  PERFORM 1 FROM ask_conversations c WHERE c.id = p_id AND c.person_id = v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'conversation not found' USING ERRCODE = 'insufficient_privilege'; END IF;
  PERFORM becomuna_auth.expire_ask_turns(v_actor);
  IF EXISTS (SELECT 1 FROM ask_turns t WHERE t.conversation_id = p_id AND t.state = 'pending') THEN
    RAISE EXCEPTION 'Ask is already answering' USING ERRCODE = 'serialization_failure';
  END IF;
  DELETE FROM ask_dispatches d USING ask_turns t WHERE t.id = d.turn_id AND t.conversation_id = p_id;
  DELETE FROM ask_turns t WHERE t.conversation_id = p_id;
  DELETE FROM ask_conversations c WHERE c.id = p_id;
END $$;

-- The person rates an answer, says why, or takes it back with no rating.
CREATE FUNCTION becomuna_auth.rate_ask_answer(p_session uuid, p_digest text, p_id uuid, p_rating text, p_reasons text[], p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_row ask_turns%ROWTYPE := becomuna_auth.own_ask_turn(p_session, p_digest, p_id);
BEGIN
  IF v_row.state <> 'completed' THEN
    RAISE EXCEPTION 'there is no answer to rate' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE ask_turns t SET rating = p_rating, rated_at = CASE WHEN p_rating IS NOT NULL THEN clock_timestamp() END,
    rating_reasons = CASE WHEN p_rating = 'down' THEN coalesce(p_reasons, '{}') ELSE '{}' END,
    rating_note = CASE WHEN p_rating = 'down' THEN nullif(btrim(p_note), '') END WHERE t.id = p_id;
END $$;

DO $privileges$
DECLARE routine record;
  v_open text[] := ARRAY['read_ask_settings','save_ask_settings','ask_status','ask_known_adults','ask_texts_naming_a_child',
    'reserve_ask_turn','ask_history','claim_ask_dispatch','settle_ask_dispatch','complete_ask_turn','settle_ask_turn',
    'my_ask_conversations','read_ask_conversation','delete_ask_conversation','rate_ask_answer',
    'note_ask_stage','current_ask_turn','stop_ask_turn'];
BEGIN
  FOR routine IN SELECT p.oid::regprocedure AS signature, p.proname::text AS name FROM pg_proc p
    WHERE p.pronamespace = 'becomuna_auth'::regnamespace AND p.proname::text = ANY (v_open || ARRAY[
      'current_ask_settings','require_ask_administrator','known_adult','expire_ask_turns','own_ask_turn']) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, becomuna_app', routine.signature);
    IF routine.name = ANY (v_open) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app', routine.signature);
    END IF;
  END LOOP;
END $privileges$;
