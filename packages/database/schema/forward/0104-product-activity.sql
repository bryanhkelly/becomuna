-- Personal product activity recording (WS-SESSION-ACTIVITY-MANAGEMENT,
-- WS-00 #204): governed page and action observations, actor-owned readback.
-- Browser observations are not audit, learning evidence, or presence proof.
CREATE TABLE public.product_activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_session_id uuid NOT NULL,
  actor_person_id uuid NOT NULL,
  session_context_id uuid NOT NULL,
  represented_person_id uuid NOT NULL,
  client_instance_id uuid NOT NULL,
  client_event_id uuid NOT NULL,
  event_kind text NOT NULL CHECK (event_kind IN ('page_view', 'action')),
  page_id text NOT NULL CHECK (page_id ~ '^[a-z][a-z0-9._-]{0,95}$'),
  action_id text CHECK (action_id ~ '^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$' AND length(action_id) <= 96),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((event_kind = 'page_view' AND action_id IS NULL
       AND page_id IN ('me.activity', 'me.settings', 'me.events', 'me.calendar'))
    OR (event_kind = 'action' AND page_id = 'me.activity'
       AND action_id IN ('me.activity.previous', 'me.activity.next') AND action_id IS NOT NULL)),
  CHECK (actor_person_id = represented_person_id),
  UNIQUE (auth_session_id, client_event_id),
  FOREIGN KEY (auth_session_id, actor_person_id)
    REFERENCES public.auth_sessions(id, actor_person_id),
  FOREIGN KEY (session_context_id, auth_session_id, represented_person_id)
    REFERENCES public.auth_session_contexts(id, session_id, represented_person_id)
);
CREATE INDEX product_activity_events_session_time
  ON public.product_activity_events(auth_session_id, received_at DESC);
CREATE INDEX product_activity_events_actor_time
  ON public.product_activity_events(actor_person_id, received_at DESC, id DESC);
REVOKE ALL ON public.product_activity_events FROM PUBLIC, becomuna_app;

-- The API must validate IDs against a governed registry before calling this
-- command. No request body, arbitrary JSON, URLs, tokens, or form values.
CREATE FUNCTION becomuna_auth.record_product_activity(
  p_session uuid, p_digest text, p_expected_grant uuid,
  p_client uuid, p_event uuid, p_kind text, p_page text, p_action text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_principal record;
  v_context uuid;
  v_id uuid;
  v_existing public.product_activity_events%ROWTYPE;
BEGIN
  -- Serialize against context rotation/revocation; never extend auth expiry
  -- or refresh managed-device idle clocks based on browser telemetry.
  PERFORM 1 FROM public.auth_sessions s
    WHERE s.id=p_session AND s.token_digest=p_digest FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid activity session' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor()
     OR v_principal.grant_id IS DISTINCT FROM p_expected_grant
     OR v_principal.grant_kind IS DISTINCT FROM 'self'
     OR v_principal.actor_person_id IS DISTINCT FROM v_principal.represented_person_id THEN
    RAISE EXCEPTION 'invalid activity context' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT c.id INTO v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=p_expected_grant
      AND c.represented_person_id=v_principal.represented_person_id;
  IF v_context IS NULL THEN
    RAISE EXCEPTION 'invalid activity context' USING ERRCODE='insufficient_privilege';
  END IF;
  -- The session row lock makes the rate check atomic with inserts across
  -- concurrent requests and clients. Replays are checked first and are free.
  SELECT * INTO v_existing FROM public.product_activity_events
    WHERE auth_session_id=p_session AND client_event_id=p_event;
  IF FOUND THEN
    IF v_existing.session_context_id IS DISTINCT FROM v_context
       OR v_existing.client_instance_id IS DISTINCT FROM p_client
       OR v_existing.event_kind IS DISTINCT FROM p_kind
       OR v_existing.page_id IS DISTINCT FROM p_page
       OR v_existing.action_id IS DISTINCT FROM p_action THEN
      RAISE EXCEPTION 'activity event replay differs' USING ERRCODE='unique_violation';
    END IF;
    RETURN v_existing.id;
  END IF;
  -- Conservative candidate ceiling: 120 new observations per rolling minute.
  -- Each HTTP batch is one transaction, so exceeding the ceiling rolls back
  -- the whole batch; it never silently drops partial receipts.
  IF (SELECT count(*) FROM public.product_activity_events
       WHERE auth_session_id=p_session
         AND received_at >= clock_timestamp() - interval '1 minute') >= 120 THEN
    RAISE EXCEPTION 'activity rate exceeded' USING ERRCODE='P0429';
  END IF;
  INSERT INTO public.product_activity_events(
    auth_session_id, actor_person_id, session_context_id, represented_person_id,
    client_instance_id, client_event_id, event_kind, page_id, action_id
  ) VALUES (
    p_session, v_principal.actor_person_id, v_context, v_principal.represented_person_id,
    p_client, p_event, p_kind, p_page, p_action
  ) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_product_activity(uuid,text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_product_activity(uuid,text,uuid,uuid,uuid,text,text,text) TO becomuna_app;

-- Restricted, actor-owned current-session readback. No arbitrary user or
-- tenant parameter; institutional reporting requires a separate scoped contract.
CREATE FUNCTION becomuna_auth.read_current_product_activity(
  p_digest text, p_limit integer DEFAULT 50
) RETURNS TABLE(id uuid, event_kind text, page_id text, action_id text, received_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor()
     OR v_principal.grant_kind IS DISTINCT FROM 'self' THEN
    RAISE EXCEPTION 'invalid activity context' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT e.id,e.event_kind,e.page_id,e.action_id,e.received_at
    FROM public.product_activity_events e
    WHERE e.auth_session_id=v_principal.session_id
      AND e.actor_person_id=v_principal.actor_person_id
      AND e.represented_person_id=v_principal.actor_person_id
    ORDER BY e.received_at DESC,e.id DESC
    LIMIT greatest(1,least(coalesce(p_limit,50),99));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_current_product_activity(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_current_product_activity(text,integer) TO becomuna_app;
