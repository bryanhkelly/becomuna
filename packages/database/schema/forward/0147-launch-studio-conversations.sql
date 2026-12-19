-- Launch Studio section conversations.
--
-- Launch Studio is a guided setup in which each section (a launch workstream)
-- is a conversation with the launch assistant. A person's message and the
-- assistant's reply are kept as append-only turns of that section. The reply
-- is reserved before the provider is called, claimed with its exact operation
-- and request identity, and then completed, failed or left uncertain; a reply
-- never changes the brief. Facts the assistant proposes are ordinary assistant
-- proposals, which a person applies or rejects through the existing commands.
--
-- Adds the Your site, Delivery and Network affiliation sections, which every
-- open launch receives. Grants no role, publishes nothing and sends nothing.

ALTER TABLE public.launch_workstreams DROP CONSTRAINT launch_workstreams_key_allowed;
ALTER TABLE public.launch_workstreams ADD CONSTRAINT launch_workstreams_key_allowed CHECK (key IN (
  'site_identity', 'delivery', 'network_affiliation', 'website_brand', 'programs_curriculum',
  'faculty_staffing', 'outreach_recruitment', 'enrollment_registration', 'operational_readiness',
  'opening_readiness_review', 'site_operations_transition'));

CREATE TABLE public.launch_conversation_turns (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  launch_id uuid NOT NULL REFERENCES public.launch_workflows(id),
  workstream_id uuid NOT NULL,
  sequence integer NOT NULL,
  author text NOT NULL,
  state text NOT NULL,
  body text,
  reply_to uuid REFERENCES public.launch_conversation_turns(id),
  created_by uuid NOT NULL REFERENCES public.persons(id),
  operation_key text,
  request_digest text,
  provider text,
  model text,
  artifact_digest text,
  proposal_id uuid REFERENCES public.launch_proposals(id),
  failure text,
  settled_at timestamptz,
  CONSTRAINT launch_conversation_turns_workstream_launch FOREIGN KEY (workstream_id, launch_id)
    REFERENCES public.launch_workstreams(id, launch_id),
  CONSTRAINT launch_conversation_turns_workstream_id_sequence_key UNIQUE (workstream_id, sequence),
  CONSTRAINT launch_conversation_turns_operation_key_key UNIQUE (operation_key),
  CONSTRAINT launch_conversation_turns_sequence_check CHECK (sequence >= 1),
  CONSTRAINT launch_conversation_turns_author_check CHECK (author IN ('person', 'assistant')),
  CONSTRAINT launch_conversation_turns_state_check CHECK (
    (author = 'person' AND state = 'completed')
    OR (author = 'assistant' AND state IN ('pending', 'submitted', 'completed', 'failed', 'uncertain'))),
  CONSTRAINT launch_conversation_turns_body_check CHECK (
    (state = 'completed') = (body IS NOT NULL)
    AND (body IS NULL OR (length(btrim(body)) >= 1
      AND (length(body) <= 4000 OR (author = 'assistant' AND length(body) <= 8000))))),
  CONSTRAINT launch_conversation_turns_reply_check CHECK ((author = 'assistant') = (reply_to IS NOT NULL)),
  CONSTRAINT launch_conversation_turns_operation_check CHECK (
    (NOT (author = 'person' OR state IN ('pending', 'failed')) OR operation_key IS NULL)
    AND (NOT (author = 'assistant' AND state IN ('submitted', 'completed')) OR operation_key IS NOT NULL)),
  CONSTRAINT launch_conversation_turns_operation_format CHECK (
    (operation_key IS NULL OR operation_key ~ '^[A-Za-z0-9_-]{1,128}$')
    AND (request_digest IS NULL OR request_digest ~ '^[a-f0-9]{64}$')
    AND (artifact_digest IS NULL OR artifact_digest ~ '^[a-f0-9]{64}$')
    AND (num_nonnulls(operation_key, request_digest, provider, model) IN (0, 4))
    AND (provider IS NULL OR length(btrim(provider)) BETWEEN 1 AND 80)
    AND (model IS NULL OR length(btrim(model)) BETWEEN 1 AND 200)),
  CONSTRAINT launch_conversation_turns_settlement CHECK (
    (author = 'person' AND settled_at IS NULL AND artifact_digest IS NULL AND proposal_id IS NULL AND failure IS NULL)
    OR (author = 'assistant' AND (
      (state IN ('pending', 'submitted') AND settled_at IS NULL AND artifact_digest IS NULL
        AND proposal_id IS NULL AND failure IS NULL)
      OR (state = 'completed' AND settled_at IS NOT NULL AND operation_key IS NOT NULL
        AND artifact_digest IS NOT NULL AND failure IS NULL)
      OR (state IN ('failed', 'uncertain') AND settled_at IS NOT NULL AND artifact_digest IS NULL
        AND proposal_id IS NULL AND failure ~ '^[a-z_]{1,60}$'))))
);
COMMENT ON TABLE public.launch_conversation_turns IS
  'Append-only person message or assistant reply in one Launch Studio section conversation';
CREATE INDEX launch_conversation_turns_launch_id ON public.launch_conversation_turns(launch_id);
CREATE INDEX launch_conversation_turns_reply_to ON public.launch_conversation_turns(reply_to);
CREATE INDEX launch_conversation_turns_proposal_id ON public.launch_conversation_turns(proposal_id);
CREATE INDEX launch_conversation_turns_created_by ON public.launch_conversation_turns(created_by);
ALTER TABLE public.launch_conversation_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.launch_conversation_turns FROM PUBLIC, becomuna_app;

-- Settled turns are immutable; an assistant reply only moves forward.
CREATE FUNCTION becomuna_auth.guard_launch_conversation_turn() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'launch conversation turns are append-only' USING ERRCODE='check_violation';
  END IF;
  IF OLD.author<>'assistant' OR OLD.state NOT IN ('pending','submitted')
    OR NEW.id<>OLD.id OR NEW.created_at<>OLD.created_at OR NEW.launch_id<>OLD.launch_id
    OR NEW.workstream_id<>OLD.workstream_id OR NEW.sequence<>OLD.sequence OR NEW.author<>OLD.author
    OR NEW.reply_to IS DISTINCT FROM OLD.reply_to OR NEW.created_by<>OLD.created_by
    OR (OLD.state='submitted' AND (NEW.state NOT IN ('completed','failed','uncertain')
      OR NEW.operation_key IS DISTINCT FROM OLD.operation_key
      OR NEW.request_digest IS DISTINCT FROM OLD.request_digest
      OR NEW.provider IS DISTINCT FROM OLD.provider OR NEW.model IS DISTINCT FROM OLD.model))
    OR (OLD.state='pending' AND NEW.state NOT IN ('submitted','failed','uncertain')) THEN
    RAISE EXCEPTION 'launch conversation turn transition denied' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_conversation_turn_append_only BEFORE UPDATE OR DELETE ON public.launch_conversation_turns
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_launch_conversation_turn();

-- Every open launch has every section, including those added after it opened.
CREATE OR REPLACE FUNCTION becomuna_auth.launch_open_workspace(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; added integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF (SELECT count(*) FROM launch_workstreams w WHERE w.launch_id=p_launch)=11 THEN RETURN p_launch; END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  INSERT INTO launch_workstreams(id,launch_id,key,updated_by)
  SELECT gen_random_uuid(),p_launch,k,actor_id FROM unnest(ARRAY['site_identity','delivery',
    'network_affiliation','website_brand','programs_curriculum','faculty_staffing','outreach_recruitment',
    'enrollment_registration','operational_readiness','opening_readiness_review',
    'site_operations_transition']) k
  ON CONFLICT (launch_id,key) DO NOTHING;
  GET DIAGNOSTICS added=ROW_COUNT;
  IF added>0 THEN
    PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_workspace.opened','launch_workflow',p_launch,
      jsonb_build_object('workstreams',added));
  END IF;
  RETURN p_launch;
END $$;

-- The open launch of a site in an operation, if any, so a person resumes it
-- without knowing its identifier.
CREATE FUNCTION becomuna_auth.launch_find_open(
  p_organization uuid,p_operation uuid,p_site uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  RETURN (SELECT w.id FROM launch_workflows w WHERE w.owner_id=p_organization AND w.operation_id=p_operation
    AND w.site_id=p_site AND w.state IN ('draft','in_progress') ORDER BY w.created_at DESC,w.id DESC LIMIT 1);
END $$;

-- Records a person's message and reserves the assistant's reply to it. A
-- section has at most one reply in flight; a reservation older than five
-- minutes is settled as uncertain first. An organization receives at most 200
-- assistant replies in any 24 hours.
CREATE FUNCTION becomuna_auth.launch_post_conversation_message(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_workstream text,p_message uuid,p_reply uuid,p_body text
) RETURNS TABLE(message_sequence integer,reply_sequence integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream launch_workstreams%ROWTYPE;
  existing launch_conversation_turns%ROWTYPE; reply launch_conversation_turns%ROWTYPE; next_sequence integer;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  stream:=becomuna_auth.launch_lock_workstream(p_launch,p_workstream);
  IF p_message IS NULL OR p_reply IS NULL OR p_message=p_reply THEN
    RAISE EXCEPTION 'invalid launch conversation message' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM launch_conversation_turns t WHERE t.id=p_message;
  IF FOUND THEN
    SELECT * INTO reply FROM launch_conversation_turns t WHERE t.id=p_reply;
    IF existing.workstream_id=stream.id AND existing.author='person' AND existing.body=p_body
      AND existing.created_by=actor_id AND reply.reply_to=p_message THEN
      RETURN QUERY SELECT existing.sequence,reply.sequence; RETURN;
    END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF p_body IS NULL OR length(btrim(p_body))=0 OR length(p_body)>4000 THEN
    RAISE EXCEPTION 'invalid launch conversation message' USING ERRCODE='check_violation';
  END IF;
  UPDATE launch_conversation_turns t SET state='uncertain',failure='reservation_expired',settled_at=clock_timestamp()
  WHERE t.workstream_id=stream.id AND t.author='assistant' AND t.state IN ('pending','submitted')
    AND t.created_at<=clock_timestamp()-interval '5 minutes';
  IF EXISTS(SELECT 1 FROM launch_conversation_turns t WHERE t.workstream_id=stream.id
    AND t.author='assistant' AND t.state IN ('pending','submitted')) THEN
    RAISE EXCEPTION 'launch assistant is already replying' USING ERRCODE='serialization_failure';
  END IF;
  -- Serialize the organization's reply count.
  PERFORM pg_advisory_xact_lock(hashtextextended('launch-conversation:'||p_organization::text,0));
  IF (SELECT count(*) FROM launch_conversation_turns t JOIN launch_workflows w ON w.id=t.launch_id
    WHERE w.owner_id=p_organization AND t.author='assistant'
      AND t.created_at>clock_timestamp()-interval '24 hours')>=200 THEN
    RAISE EXCEPTION 'launch assistant daily limit reached' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT coalesce(max(t.sequence),0)+1 INTO next_sequence FROM launch_conversation_turns t
  WHERE t.workstream_id=stream.id;
  INSERT INTO launch_conversation_turns(id,launch_id,workstream_id,sequence,author,state,body,created_by)
  VALUES(p_message,p_launch,stream.id,next_sequence,'person','completed',p_body,actor_id);
  INSERT INTO launch_conversation_turns(id,launch_id,workstream_id,sequence,author,state,reply_to,created_by)
  VALUES(p_reply,p_launch,stream.id,next_sequence+1,'assistant','pending',p_message,actor_id);
  -- Audit the identity of the message, never its text.
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_conversation.message_posted',
    'launch_conversation_turn',p_message,jsonb_build_object('launchId',p_launch,'workstream',stream.key,
      'replyId',p_reply,'sequence',next_sequence));
  RETURN QUERY SELECT next_sequence,next_sequence+1;
END $$;

-- Pins the reply's exact operation before the provider is called. Returns
-- false when the reply is not pending, so it is never dispatched twice.
CREATE FUNCTION becomuna_auth.launch_claim_conversation_reply(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_reply uuid,p_operation_key text,p_request_digest text,p_provider text,p_model text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; reply launch_conversation_turns%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT * INTO reply FROM launch_conversation_turns t WHERE t.id=p_reply AND t.launch_id=p_launch
    AND t.author='assistant' FOR UPDATE;
  IF NOT FOUND OR reply.created_by<>actor_id THEN
    RAISE EXCEPTION 'launch conversation reply not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF reply.state<>'pending' OR reply.created_at<=clock_timestamp()-interval '5 minutes' THEN RETURN false; END IF;
  UPDATE launch_conversation_turns t SET state='submitted',operation_key=p_operation_key,
    request_digest=p_request_digest,provider=p_provider,model=p_model WHERE t.id=p_reply;
  RETURN true;
END $$;

-- Settles a claimed reply with its text and, if the assistant proposed brief
-- changes, the assistant proposal of the same section that carries them.
CREATE FUNCTION becomuna_auth.launch_complete_conversation_reply(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_reply uuid,p_operation_key text,p_body text,p_artifact_digest text,p_proposal uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; reply launch_conversation_turns%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT * INTO reply FROM launch_conversation_turns t WHERE t.id=p_reply AND t.launch_id=p_launch
    AND t.author='assistant' FOR UPDATE;
  IF NOT FOUND OR reply.created_by<>actor_id THEN
    RAISE EXCEPTION 'launch conversation reply not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF reply.state='completed' AND reply.operation_key=p_operation_key AND reply.body=p_body
    AND reply.artifact_digest=p_artifact_digest AND reply.proposal_id IS NOT DISTINCT FROM p_proposal THEN
    RETURN;
  END IF;
  IF reply.state<>'submitted' OR reply.operation_key IS DISTINCT FROM p_operation_key THEN
    RAISE EXCEPTION 'launch conversation reply is not awaiting settlement' USING ERRCODE='serialization_failure';
  END IF;
  IF p_proposal IS NOT NULL AND NOT EXISTS(SELECT 1 FROM launch_proposals p WHERE p.id=p_proposal
    AND p.workstream_id=reply.workstream_id AND p.origin='assistant' AND p.created_by=actor_id) THEN
    RAISE EXCEPTION 'launch proposal not found' USING ERRCODE='insufficient_privilege';
  END IF;
  UPDATE launch_conversation_turns t SET state='completed',body=p_body,artifact_digest=p_artifact_digest,
    proposal_id=p_proposal,settled_at=clock_timestamp() WHERE t.id=p_reply;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_conversation.replied',
    'launch_conversation_turn',p_reply,jsonb_build_object('launchId',p_launch,'operationKey',p_operation_key,
      'provider',reply.provider,'model',reply.model,'artifactDigest',p_artifact_digest,'proposalId',p_proposal));
END $$;

-- Settles a reply that will not be completed. A reply that reached the
-- provider is uncertain, never failed: it is not dispatched again.
CREATE FUNCTION becomuna_auth.launch_settle_conversation_reply_failure(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_reply uuid,p_state text,p_failure text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; reply launch_conversation_turns%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF p_state IS NULL OR p_state NOT IN ('failed','uncertain') OR p_failure IS NULL OR p_failure !~ '^[a-z_]{1,60}$' THEN
    RAISE EXCEPTION 'invalid launch conversation failure' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO reply FROM launch_conversation_turns t WHERE t.id=p_reply AND t.launch_id=p_launch
    AND t.author='assistant' FOR UPDATE;
  IF NOT FOUND OR reply.created_by<>actor_id THEN
    RAISE EXCEPTION 'launch conversation reply not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF reply.state=p_state AND reply.failure=p_failure THEN RETURN; END IF;
  IF reply.state NOT IN ('pending','submitted') OR (reply.state='submitted' AND p_state='failed') THEN
    RAISE EXCEPTION 'launch conversation reply is not awaiting settlement' USING ERRCODE='serialization_failure';
  END IF;
  UPDATE launch_conversation_turns t SET state=p_state,failure=p_failure,settled_at=clock_timestamp()
  WHERE t.id=p_reply;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_conversation.reply_'||p_state,
    'launch_conversation_turn',p_reply,jsonb_build_object('launchId',p_launch,'failure',p_failure));
END $$;

CREATE FUNCTION becomuna_auth.launch_read_conversation(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_workstream text,p_limit integer
) RETURNS TABLE(id uuid,created_at timestamptz,sequence integer,author text,state text,body text,
  reply_to uuid,created_by uuid,provider text,model text,proposal_id uuid,failure text,settled_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE stream_id uuid;
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT w.id INTO stream_id FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.key=p_workstream;
  IF stream_id IS NULL THEN RAISE EXCEPTION 'workstream not found' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN QUERY SELECT recent.* FROM (
    SELECT t.id,t.created_at,t.sequence,t.author,t.state,t.body,t.reply_to,t.created_by,t.provider,t.model,
      t.proposal_id,t.failure,t.settled_at
    FROM launch_conversation_turns t WHERE t.workstream_id=stream_id
    ORDER BY t.sequence DESC LIMIT least(greatest(coalesce(p_limit,100),1),200)) recent
  ORDER BY recent.sequence;
END $$;

DO $privileges$
DECLARE routine record;
BEGIN
  FOR routine IN SELECT p.oid::regprocedure AS signature,p.proname::text AS name FROM pg_proc p
    WHERE p.pronamespace='becomuna_auth'::regnamespace AND p.proname::text=ANY(ARRAY[
      'guard_launch_conversation_turn','launch_open_workspace','launch_find_open',
      'launch_post_conversation_message','launch_claim_conversation_reply',
      'launch_complete_conversation_reply','launch_settle_conversation_reply_failure',
      'launch_read_conversation']) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,becomuna_app',routine.signature);
    IF routine.name<>'guard_launch_conversation_turn' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app',routine.signature);
    END IF;
  END LOOP;
END $privileges$;
