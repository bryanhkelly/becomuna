-- Personal product activity retention and self-service erasure.
-- Observations are kept for 90 days. Every new observation deletes up to 200
-- expired rows across all accounts, oldest first, skipping locked rows, so
-- retention needs no separate worker role. A person can erase all of their
-- own observations at any time; one audit row records the count, not content.
CREATE INDEX product_activity_events_received
  ON public.product_activity_events(received_at);

CREATE FUNCTION becomuna_auth.prune_expired_product_activity(p_limit integer DEFAULT 200)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_count integer;
BEGIN
  WITH expired AS (
    SELECT e.id FROM public.product_activity_events e
    WHERE e.received_at < clock_timestamp() - interval '90 days'
    ORDER BY e.received_at
    LIMIT greatest(1, least(coalesce(p_limit, 200), 1000))
    FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM public.product_activity_events e USING expired x
    WHERE e.id = x.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM removed;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.prune_expired_product_activity(integer) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.record_product_activity(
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
  -- Retention: each new observation removes a bounded batch of expired ones.
  PERFORM becomuna_auth.prune_expired_product_activity(200);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_product_activity(uuid,text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_product_activity(uuid,text,uuid,uuid,uuid,text,text,text) TO becomuna_app;

-- Erase every product activity observation of the calling person, across all
-- of their sessions. Own self context only; never another person's records.
CREATE FUNCTION becomuna_auth.erase_my_product_activity(p_session uuid, p_digest text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record; v_context uuid; v_count integer;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_principal.grant_kind IS DISTINCT FROM 'self'
     OR v_principal.represented_person_id IS DISTINCT FROM v_principal.actor_person_id THEN
    RAISE EXCEPTION 'command requires active self context' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=v_principal.grant_id;
  WITH removed AS (
    DELETE FROM public.product_activity_events e
    WHERE e.actor_person_id = v_principal.actor_person_id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM removed;
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'product_activity.erased','person',
    v_principal.actor_person_id,clock_timestamp(),jsonb_build_object('count',v_count),
    p_session,v_principal.actor_person_id,v_context
  );
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.erase_my_product_activity(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.erase_my_product_activity(uuid,text) TO becomuna_app;
