-- Account security: devices, unrecognized sign-ins, the organization
-- security view and workspace page activity (WS-SESSION-SECURITY,
-- product-owner directed).
--   1. Each sign-in is linked to the device it came from; a person can name
--      their devices, see them and forget one, which signs it out.
--   2. "This wasn't me": a person reports a sign-in they do not recognize,
--      which signs out that sign-in and every other sign-in on its device and
--      forgets the device, so its next sign-in alerts again.
--   3. Administrators read their organization's security events: idle limit
--      changes, administrator sign-outs and the account security events of
--      people they manage there.
--   4. Workspace page views join the governed activity registry. Collection
--      stays limited to the person's own self context, 90-day retention and
--      self-only readback.

-- ---------------------------------------------------------------------------
-- 1. Sign-in devices
-- ---------------------------------------------------------------------------

-- A person's own name for a device. Never derived from the browser.
ALTER TABLE public.account_sign_in_devices
  ADD COLUMN label text
  CONSTRAINT account_sign_in_devices_label_check
  CHECK (label IS NULL OR (label = btrim(label) AND length(label) BETWEEN 1 AND 60));

-- The device a sign-in session came from. Sessions opened before this
-- migration, or that sent no device marker, have no row.
CREATE TABLE public.auth_session_devices (
  session_id uuid PRIMARY KEY REFERENCES public.auth_sessions(id),
  device_id uuid NOT NULL REFERENCES public.account_sign_in_devices(id)
);
CREATE INDEX auth_session_devices_device ON public.auth_session_devices(device_id);
REVOKE ALL ON public.auth_session_devices FROM PUBLIC, becomuna_app;

-- A device leaves with its links, whoever removes it: forgetting, reporting,
-- the stale-device prune or anonymization.
CREATE FUNCTION becomuna_auth.remove_sign_in_device_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  DELETE FROM public.auth_session_devices l WHERE l.device_id = OLD.id;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.remove_sign_in_device_links() FROM PUBLIC;
CREATE TRIGGER remove_sign_in_device_links
  BEFORE DELETE ON public.account_sign_in_devices
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.remove_sign_in_device_links();

-- As 0128, now linking the session to its device and auditing each alert.
CREATE OR REPLACE FUNCTION becomuna_auth.record_sign_in_device(
  p_session uuid, p_device_digest text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_session public.auth_sessions%ROWTYPE;
  v_known boolean;
  v_learning boolean;
  v_device uuid;
  v_alerted boolean;
BEGIN
  IF p_device_digest IS NOT NULL AND p_device_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid device marker' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT s.* INTO v_session FROM public.auth_sessions s
  WHERE s.id = p_session AND s.actor_person_id = becomuna_auth.actor()
    AND s.revoked_at IS NULL
    AND s.authenticated_at >= clock_timestamp() - interval '5 minutes'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  -- Serialize concurrent sign-ins of one account.
  PERFORM 1 FROM public.accounts a WHERE a.id = v_session.account_id FOR UPDATE;
  v_learning := NOT EXISTS (
    SELECT 1 FROM public.account_sign_in_devices d WHERE d.account_id = v_session.account_id);
  v_known := p_device_digest IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.account_sign_in_devices d
    WHERE d.account_id = v_session.account_id AND d.device_digest = p_device_digest);
  IF p_device_digest IS NOT NULL THEN
    INSERT INTO public.account_sign_in_devices(account_id, device_digest)
    VALUES (v_session.account_id, p_device_digest)
    ON CONFLICT (account_id, device_digest)
      DO UPDATE SET last_seen_at = greatest(EXCLUDED.last_seen_at, account_sign_in_devices.last_seen_at)
    RETURNING id INTO v_device;
    INSERT INTO public.auth_session_devices(session_id, device_id)
    VALUES (p_session, v_device)
    ON CONFLICT (session_id) DO UPDATE SET device_id = EXCLUDED.device_id;
  END IF;
  IF v_known OR (v_learning AND p_device_digest IS NOT NULL) THEN
    RETURN false;
  END IF;
  INSERT INTO public.notifications(id, person_id, kind, payload, state)
  VALUES (md5('sign-in-alert:' || p_session::text)::uuid, v_session.actor_person_id, 'other',
    jsonb_build_object(
      'event', 'account.sign_in.new_device',
      'sessionId', p_session::text,
      'method', v_session.authentication_method,
      'signedInAt', to_char(v_session.authenticated_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
    'unread')
  ON CONFLICT (id) DO NOTHING;
  v_alerted := FOUND;
  IF v_alerted THEN
    INSERT INTO public.audit_events(
      id,actor_id,action,object_type,object_id,occurred_at,details,
      auth_session_id,represented_person_id
    ) VALUES (
      gen_random_uuid(),v_session.actor_person_id,'account.sign_in.new_device','auth_session',
      p_session,clock_timestamp(),
      jsonb_build_object('method',v_session.authentication_method),
      p_session,v_session.actor_person_id
    );
  END IF;
  RETURN v_alerted;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_sign_in_device(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_sign_in_device(uuid, text) TO becomuna_app;

-- The caller's own sign-in devices, most recently seen first, with how many
-- active sessions each has and whether it is the calling session's device.
CREATE FUNCTION becomuna_auth.list_my_sign_in_devices(p_session uuid, p_digest text)
RETURNS TABLE(
  id uuid, label text, first_seen_at timestamptz, last_seen_at timestamptz,
  current_device boolean, active_sessions integer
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
  RETURN QUERY
  SELECT d.id, d.label, d.first_seen_at, d.last_seen_at,
    EXISTS (SELECT 1 FROM public.auth_session_devices l
      WHERE l.device_id = d.id AND l.session_id = p_session),
    (SELECT count(*)::integer FROM public.auth_session_devices l
      JOIN public.auth_sessions s ON s.id = l.session_id
      WHERE l.device_id = d.id AND s.revoked_at IS NULL AND s.expires_at > now()
        AND s.actor_person_id = v_principal.actor_person_id)
  FROM public.account_sign_in_devices d
  WHERE d.account_id = v_principal.account_id
  ORDER BY d.last_seen_at DESC, d.id
  LIMIT 100;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_sign_in_devices(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_sign_in_devices(uuid,text) TO becomuna_app;

-- Names one of the caller's devices; NULL clears the name.
CREATE FUNCTION becomuna_auth.rename_my_sign_in_device(
  p_session uuid, p_digest text, p_device uuid, p_label text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record; v_id uuid;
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
  UPDATE public.account_sign_in_devices d
  SET label = nullif(btrim(p_label), '')
  WHERE d.id = p_device AND d.account_id = v_principal.account_id
  RETURNING d.id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'device not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.rename_my_sign_in_device(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.rename_my_sign_in_device(uuid,text,uuid,text) TO becomuna_app;

-- Signs out every active session of the device except the caller's, then
-- forgets the device. Shared by forgetting a device and reporting a sign-in.
CREATE FUNCTION becomuna_auth.revoke_and_forget_sign_in_device(
  p_session uuid, p_actor uuid, p_context uuid, p_device uuid, p_scope text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_count integer;
BEGIN
  WITH revoked AS (
    UPDATE public.auth_sessions s SET revoked_at = clock_timestamp()
    FROM public.auth_session_devices l
    WHERE l.device_id = p_device AND s.id = l.session_id
      AND s.id <> p_session AND s.actor_person_id = p_actor
      AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
    RETURNING s.id
  ), audited AS (
    INSERT INTO public.audit_events(
      id,actor_id,action,object_type,object_id,occurred_at,details,
      auth_session_id,represented_person_id,session_context_id
    )
    SELECT gen_random_uuid(),p_actor,'auth_session.revoked','auth_session',r.id,
      clock_timestamp(),jsonb_build_object('scope',p_scope),p_session,p_actor,p_context
    FROM revoked r
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM audited;
  DELETE FROM public.account_sign_in_devices d WHERE d.id = p_device;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_and_forget_sign_in_device(uuid,uuid,uuid,uuid,text) FROM PUBLIC;

-- Forgets one of the caller's devices and signs it out. Needs a recent
-- confirmation; the calling session's own device cannot be forgotten.
CREATE FUNCTION becomuna_auth.forget_my_sign_in_device(
  p_session uuid, p_digest text, p_device uuid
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
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.account_sign_in_devices d
  WHERE d.id = p_device AND d.account_id = v_principal.account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'device not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auth_session_devices l
             WHERE l.device_id = p_device AND l.session_id = p_session) THEN
    RAISE EXCEPTION 'this device is the current device' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=v_principal.grant_id;
  v_count := becomuna_auth.revoke_and_forget_sign_in_device(
    p_session, v_principal.actor_person_id, v_context, p_device, 'forgotten_device');
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'account.sign_in_device.forgotten',
    'account_sign_in_device',p_device,clock_timestamp(),
    jsonb_build_object('revokedCount',v_count),
    p_session,v_principal.actor_person_id,v_context
  );
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.forget_my_sign_in_device(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.forget_my_sign_in_device(uuid,text,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. Reporting an unrecognized sign-in
-- ---------------------------------------------------------------------------

-- The reported session must be one of the caller's own, other than the
-- calling session and not on the calling session's device. It is signed out
-- with every other session on its device, the device is forgotten and the
-- sign-in alert is marked read. Needs a recent confirmation, like signing
-- out every other session. Returns the number of sessions signed out.
CREATE FUNCTION becomuna_auth.report_unrecognized_sign_in(
  p_session uuid, p_digest text, p_reported uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_principal record; v_context uuid; v_device uuid; v_count integer := 0;
  v_revoked boolean := false;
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
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_reported IS NULL OR p_reported = p_session THEN
    RAISE EXCEPTION 'the current sign-in cannot be reported' USING ERRCODE='invalid_parameter_value';
  END IF;
  PERFORM 1 FROM public.auth_sessions s
  WHERE s.id = p_reported AND s.account_id = v_principal.account_id
    AND s.actor_person_id = v_principal.actor_person_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'session not found' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT l.device_id INTO v_device FROM public.auth_session_devices l
  WHERE l.session_id = p_reported;
  IF v_device IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.auth_session_devices l
    WHERE l.device_id = v_device AND l.session_id = p_session) THEN
    RAISE EXCEPTION 'the reported sign-in is on this device' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=v_principal.grant_id;
  UPDATE public.auth_sessions s SET revoked_at = clock_timestamp()
  WHERE s.id = p_reported AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp();
  IF FOUND THEN
    v_revoked := true;
    v_count := 1;
    INSERT INTO public.audit_events(
      id,actor_id,action,object_type,object_id,occurred_at,details,
      auth_session_id,represented_person_id,session_context_id
    ) VALUES (
      gen_random_uuid(),v_principal.actor_person_id,'auth_session.revoked','auth_session',
      p_reported,clock_timestamp(),'{"scope":"unrecognized_sign_in"}'::jsonb,
      p_session,v_principal.actor_person_id,v_context
    );
  END IF;
  IF v_device IS NOT NULL THEN
    v_count := v_count + becomuna_auth.revoke_and_forget_sign_in_device(
      p_session, v_principal.actor_person_id, v_context, v_device, 'unrecognized_sign_in');
  END IF;
  UPDATE public.notifications n SET state = 'read'
  WHERE n.id = md5('sign-in-alert:' || p_reported::text)::uuid
    AND n.person_id = v_principal.actor_person_id AND n.state = 'unread';
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'account.sign_in.reported_unrecognized',
    'auth_session',p_reported,clock_timestamp(),
    jsonb_build_object('revokedCount',v_count,'deviceForgotten',v_device IS NOT NULL),
    p_session,v_principal.actor_person_id,v_context
  );
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.report_unrecognized_sign_in(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.report_unrecognized_sign_in(uuid,text,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Organization security events
-- ---------------------------------------------------------------------------

-- As 0128, adding one summary audit row per administrator sign-out.
CREATE OR REPLACE FUNCTION becomuna_auth.sign_out_organization_person(
  p_session uuid, p_digest text, p_organization uuid, p_person uuid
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
  IF p_person IS NULL OR p_person = v_principal.actor_person_id THEN
    RAISE EXCEPTION 'use self-service session sign-out' USING ERRCODE='invalid_parameter_value';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=v_principal.grant_id;
  PERFORM 1 FROM public.auth_sessions s
  WHERE s.actor_person_id = p_person AND s.revoked_at IS NULL
  ORDER BY s.id FOR UPDATE;
  WITH revoked AS (
    UPDATE public.auth_sessions s SET revoked_at=clock_timestamp()
    WHERE s.actor_person_id = p_person
      AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
    RETURNING s.id
  ), audited AS (
    INSERT INTO public.audit_events(
      id,actor_id,action,object_type,object_id,occurred_at,details,
      auth_session_id,represented_person_id,session_context_id
    )
    SELECT gen_random_uuid(),v_principal.actor_person_id,'auth_session.revoked','auth_session',
      r.id,clock_timestamp(),
      jsonb_build_object('scope','organization_administrator','organizationId',p_organization::text,
        'personId',p_person::text),
      p_session,v_principal.actor_person_id,v_context
    FROM revoked r
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM audited;
  -- One summary row the organization security view reads.
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'organization.person.signed_out','person',
    p_person,clock_timestamp(),
    jsonb_build_object('organizationId',p_organization::text,'revokedCount',v_count),
    p_session,v_principal.actor_person_id,v_context
  );
  IF v_count > 0 THEN
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (gen_random_uuid(), p_person, 'other',
      jsonb_build_object(
        'event', 'account.sessions.revoked_by_administrator',
        'organizationId', p_organization::text,
        'revokedCount', v_count),
      'unread');
  END IF;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.sign_out_organization_person(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.sign_out_organization_person(uuid,text,uuid,uuid) TO becomuna_app;

-- Security events an organization administrator may read, newest first:
-- idle limit changes and administrator sign-outs in the organization, and
-- the account security events of people the caller manages there (the rule
-- administrator sign-out uses). Only names, times and counts are returned.
CREATE FUNCTION becomuna_auth.list_organization_security_events(
  p_session uuid, p_digest text, p_organization uuid,
  p_before uuid, p_limit integer
) RETURNS TABLE(
  id uuid, action text, occurred_at timestamptz,
  actor_person_id uuid, actor_name text,
  subject_person_id uuid, subject_name text,
  revoked_count integer, idle_timeout_minutes integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record; v_before timestamptz;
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
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  -- The cursor is the last event read; its time orders the next page.
  IF p_before IS NOT NULL THEN
    SELECT a.occurred_at INTO v_before FROM public.audit_events a WHERE a.id = p_before;
    IF v_before IS NULL THEN
      RAISE EXCEPTION 'cursor not found' USING ERRCODE='invalid_parameter_value';
    END IF;
  END IF;
  RETURN QUERY
  WITH events AS (
    SELECT a.id, a.action, a.occurred_at, a.actor_id,
      CASE WHEN a.action = 'organization.person.signed_out' THEN a.object_id
        WHEN a.action LIKE 'account.%' THEN a.actor_id END AS subject_id,
      a.details
    FROM public.audit_events a
    WHERE (p_before IS NULL OR (a.occurred_at, a.id) < (v_before, p_before))
      AND (
        (a.action = 'organization.session_policy.changed' AND a.object_id = p_organization)
        OR (a.action = 'organization.person.signed_out'
            AND a.details->>'organizationId' = p_organization::text)
        OR (a.action IN ('account.sign_in.new_device', 'account.sign_in.reported_unrecognized',
                         'account.sign_in_device.forgotten')
            AND EXISTS (
              SELECT 1 FROM public.role_assignments ra
              WHERE ra.person_id = a.actor_id
                AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
                AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')))
      )
    ORDER BY a.occurred_at DESC, a.id DESC
    LIMIT greatest(1, least(coalesce(p_limit, 51), 101))
  )
  SELECT e.id, e.action, e.occurred_at, e.actor_id,
    btrim(coalesce(nullif(actor.preferred_name, ''), actor.given_name) || ' ' || actor.family_name),
    e.subject_id,
    btrim(coalesce(nullif(subject.preferred_name, ''), subject.given_name) || ' ' || subject.family_name),
    CASE WHEN e.details ? 'revokedCount' THEN (e.details->>'revokedCount')::integer END,
    CASE WHEN e.action = 'organization.session_policy.changed'
      THEN (e.details->>'idleTimeoutMinutes')::integer END
  FROM events e
  LEFT JOIN public.persons actor ON actor.id = e.actor_id
  LEFT JOIN public.persons subject ON subject.id = e.subject_id
  ORDER BY e.occurred_at DESC, e.id DESC;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_organization_security_events(uuid,text,uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_organization_security_events(uuid,text,uuid,uuid,integer) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. Workspace page activity
-- ---------------------------------------------------------------------------

-- Page views of workspace pages, by authored route identity only: never the
-- class, organization, event or person a path names. Restricted surfaces
-- (grades, attendance, support, billing, person records) stay unregistered.
INSERT INTO public.product_activity_identifiers(kind, page_id, identifier) VALUES
  ('page', 'dashboard', 'dashboard'),
  ('page', 'intelligence', 'intelligence'),
  ('page', 'intelligence.by-domain', 'intelligence.by-domain'),
  ('page', 'reports', 'reports'),
  ('page', 'reports.by-report-key', 'reports.by-report-key'),
  ('page', 'events', 'events'),
  ('page', 'events.by-event-id', 'events.by-event-id'),
  ('page', 'learning', 'learning'),
  ('page', 'learning.classroom-connect', 'learning.classroom-connect'),
  ('page', 'learning.assignments', 'learning.assignments'),
  ('page', 'learning.classes.by-class-id', 'learning.classes.by-class-id'),
  ('page', 'teaching', 'teaching'),
  ('page', 'teaching.classes.by-class-id', 'teaching.classes.by-class-id'),
  ('page', 'facilitation', 'facilitation'),
  ('page', 'calendar', 'calendar'),
  ('page', 'calendar.by-source.by-event-id', 'calendar.by-source.by-event-id'),
  ('page', 'school-calendar', 'school-calendar'),
  ('page', 'website-templates', 'website-templates'),
  ('page', 'organizations.by-organization-id.operations.by-operation-id.sites.by-site-id.website', 'organizations.by-organization-id.operations.by-operation-id.sites.by-site-id.website'),
  ('page', 'organizations.by-organization-id.sites.by-site-id.settings', 'organizations.by-organization-id.sites.by-site-id.settings'),
  ('page', 'organizations.by-organization-id.sites.by-site-id.launch', 'organizations.by-organization-id.sites.by-site-id.launch'),
  ('page', 'organizations.by-organization-id.sites.by-site-id.launches.by-launch-id', 'organizations.by-organization-id.sites.by-site-id.launches.by-launch-id'),
  ('page', 'organizations.by-organization-id.campaigns', 'organizations.by-organization-id.campaigns'),
  ('page', 'organizations.by-organization-id.campaigns.by-campaign-id', 'organizations.by-organization-id.campaigns.by-campaign-id'),
  ('page', 'conferences', 'conferences'),
  ('page', 'discover', 'discover'),
  ('page', 'discover.by-deployment-id', 'discover.by-deployment-id'),
  ('page', 'register.by-class-id', 'register.by-class-id'),
  ('page', 'sessions.by-occurrence-id', 'sessions.by-occurrence-id'),
  ('page', 'programs', 'programs'),
  ('page', 'catalog', 'catalog'),
  ('page', 'curriculum', 'curriculum'),
  ('page', 'deployments', 'deployments'),
  ('page', 'deployments.by-deployment-id', 'deployments.by-deployment-id'),
  ('page', 'classes', 'classes'),
  ('page', 'classes.by-class-id', 'classes.by-class-id'),
  ('page', 'completion', 'completion'),
  ('page', 'organizations', 'organizations'),
  ('page', 'organizations.by-organization-id.professional-services', 'organizations.by-organization-id.professional-services'),
  ('page', 'organizations.by-organization-id.funding', 'organizations.by-organization-id.funding'),
  ('page', 'organizations.by-organization-id.purchasing', 'organizations.by-organization-id.purchasing'),
  ('page', 'organizations.by-organization-id', 'organizations.by-organization-id'),
  ('page', 'organizations.by-organization-id.people', 'organizations.by-organization-id.people'),
  ('page', 'organizations.by-organization-id.relationships', 'organizations.by-organization-id.relationships'),
  ('page', 'organizations.by-organization-id.classification', 'organizations.by-organization-id.classification'),
  ('page', 'organizations.by-organization-id.settings', 'organizations.by-organization-id.settings'),
  ('page', 'organizations.by-organization-id.go-links', 'organizations.by-organization-id.go-links');
