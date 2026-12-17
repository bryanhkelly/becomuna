-- Self-service account session administration: inventory, remote sign-out
-- of one or all other sessions, authenticated-use activity recording and the
-- managed-device idle state. No new session store, raw credential disclosure,
-- or direct app-role updates.
CREATE FUNCTION becomuna_auth.list_account_sessions(
  p_session uuid, p_digest text, p_limit integer, p_after uuid
) RETURNS TABLE(
  id uuid, authentication_method text, authenticated_at timestamptz,
  last_activity_at timestamptz, expires_at timestamptz,
  current_session boolean, managed_device boolean, shared_device boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record;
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
  RETURN QUERY SELECT s.id,s.authentication_method,s.authenticated_at,s.last_activity_at,
    s.expires_at,s.id=p_session,s.registered_device_id IS NOT NULL,s.shared_device
  FROM public.auth_sessions s
  WHERE s.account_id=v_principal.account_id
    AND s.actor_person_id=v_principal.actor_person_id
    AND s.revoked_at IS NULL AND s.expires_at>now()
    AND (p_after IS NULL OR s.id>p_after)
    AND EXISTS (SELECT 1 FROM public.session_status(s.id,now()) status WHERE status.allowed)
  ORDER BY s.id
  LIMIT greatest(1,least(coalesce(p_limit,51),100));
END $$;

CREATE FUNCTION becomuna_auth.revoke_other_account_session(
  p_session uuid, p_digest text, p_target uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record; v_changed uuid; v_context uuid;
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
  IF p_target IS NULL OR p_target=p_session THEN
    RAISE EXCEPTION 'use current-session revocation' USING ERRCODE='invalid_parameter_value';
  END IF;
  -- Lock caller and target in consistent order so two sessions attempting to
  -- revoke each other cannot both authorize using stale credentials.
  PERFORM 1 FROM public.auth_sessions s
  WHERE s.account_id=v_principal.account_id AND s.actor_person_id=v_principal.actor_person_id
    AND s.id IN (p_session,p_target)
  ORDER BY s.id FOR UPDATE;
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
  IF NOT EXISTS (SELECT 1 FROM public.auth_sessions s
    WHERE s.id=p_target AND s.account_id=v_principal.account_id
      AND s.actor_person_id=v_principal.actor_person_id) THEN
    RAISE EXCEPTION 'session unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  -- Reuse the canonical auth_sessions revocation trigger to close represented
  -- context and active study intervals. An exact retry has no second effect.
  UPDATE public.auth_sessions s SET revoked_at=clock_timestamp()
  WHERE s.id=p_target AND s.account_id=v_principal.account_id
    AND s.actor_person_id=v_principal.actor_person_id AND s.revoked_at IS NULL
  RETURNING s.id INTO v_changed;
  IF v_changed IS NOT NULL THEN
    SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
      WHERE c.session_id=p_session AND c.ended_at IS NULL
        AND c.representation_grant_id=v_principal.grant_id;
    INSERT INTO public.audit_events(
      id,actor_id,action,object_type,object_id,occurred_at,details,
      auth_session_id,represented_person_id,session_context_id
    ) VALUES (
      gen_random_uuid(),v_principal.actor_person_id,'auth_session.revoked','auth_session',
      p_target,clock_timestamp(),'{}'::jsonb,p_session,v_principal.actor_person_id,v_context
    );
  END IF;
  RETURN p_target;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_account_sessions(uuid,text,integer,uuid),
  becomuna_auth.revoke_other_account_session(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_account_sessions(uuid,text,integer,uuid),
  becomuna_auth.revoke_other_account_session(uuid,text,uuid) TO becomuna_app;

-- Authenticated use advances the sign-in session's last recorded activity.
-- Today only learner study events move auth_sessions.last_activity_at, so the
-- account inventory reports opening time and managed-device sessions reach
-- their idle limit while in active use. The API calls this once per verified
-- request after authentication; it is throttled, never blocks on contention,
-- and cannot revive a session that session_status already denies (revoked,
-- expired, idle, device or grant no longer valid). It records no page, route,
-- address or device detail: product activity observations stay separate.
CREATE FUNCTION becomuna_auth.record_session_activity(
  p_session uuid, p_digest text, p_min_interval_seconds integer DEFAULT 60
) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_principal record;
  v_interval interval := make_interval(
    secs => greatest(1, least(coalesce(p_min_interval_seconds, 60), 900)));
  v_at timestamptz := clock_timestamp();
  v_recorded timestamptz;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session THEN
    RETURN NULL;
  END IF;
  -- SKIP LOCKED: a concurrent request or revocation holding the row wins;
  -- this request neither waits nor fails, and the next one records activity.
  UPDATE public.auth_sessions s SET last_activity_at = v_at
  WHERE s.id = (
    SELECT t.id FROM public.auth_sessions t
    WHERE t.id = p_session AND t.revoked_at IS NULL AND t.expires_at > v_at
      AND t.last_activity_at <= v_at - v_interval
    FOR UPDATE SKIP LOCKED
  )
  RETURNING s.last_activity_at INTO v_recorded;
  RETURN v_recorded;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_session_activity(uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_session_activity(uuid,text,integer) TO becomuna_app;

-- Sign out of every other session on the account in one command. The calling
-- session stays signed in; each newly revoked session gets one audit row and
-- the canonical revocation trigger closes its contexts and study intervals.
-- Sessions are locked in id order, matching single-session revocation, so a
-- competing remote revocation of the caller cannot interleave.
CREATE FUNCTION becomuna_auth.revoke_other_account_sessions(
  p_session uuid, p_digest text
) RETURNS integer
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
  PERFORM 1 FROM public.auth_sessions s
  WHERE s.account_id=v_principal.account_id AND s.actor_person_id=v_principal.actor_person_id
    AND (s.id=p_session OR s.revoked_at IS NULL)
  ORDER BY s.id FOR UPDATE;
  -- Re-check after locking: the caller may have been revoked while waiting.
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
  WITH revoked AS (
    UPDATE public.auth_sessions s SET revoked_at=clock_timestamp()
    WHERE s.account_id=v_principal.account_id
      AND s.actor_person_id=v_principal.actor_person_id
      AND s.id<>p_session AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
    RETURNING s.id
  ), audited AS (
    INSERT INTO public.audit_events(
      id,actor_id,action,object_type,object_id,occurred_at,details,
      auth_session_id,represented_person_id,session_context_id
    )
    SELECT gen_random_uuid(),v_principal.actor_person_id,'auth_session.revoked','auth_session',
      r.id,clock_timestamp(),'{"scope":"all_other_sessions"}'::jsonb,p_session,
      v_principal.actor_person_id,v_context
    FROM revoked r
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM audited;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.revoke_other_account_sessions(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_other_account_sessions(uuid,text) TO becomuna_app;

-- Idle state of the calling session, for the browser's idle warning. Only a
-- session opened on a registered managed device has an idle limit; others
-- return null timeout and deadline. With p_record the call is the explicit
-- "stay signed in" action: it records activity without the request throttle
-- (one-second floor) before reporting. Returns no row for a session that
-- session_status already denies, so it never extends or revives one.
CREATE FUNCTION becomuna_auth.current_session_idle_state(
  p_session uuid, p_digest text, p_record boolean DEFAULT false
) RETURNS TABLE (
  last_activity_at timestamptz,
  idle_timeout_minutes integer,
  idle_expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session THEN
    RETURN;
  END IF;
  IF p_record THEN
    PERFORM becomuna_auth.record_session_activity(p_session, p_digest, 1);
  END IF;
  RETURN QUERY
  SELECT s.last_activity_at, pol.idle_timeout_minutes,
    s.last_activity_at + make_interval(mins => pol.idle_timeout_minutes)
  FROM public.auth_sessions s
  LEFT JOIN public.site_device_policies pol
    ON s.registered_device_id IS NOT NULL AND pol.id = s.device_policy_id
  WHERE s.id = p_session;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.current_session_idle_state(uuid,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.current_session_idle_state(uuid,text,boolean) TO becomuna_app;
