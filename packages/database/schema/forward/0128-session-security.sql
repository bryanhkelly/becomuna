-- Session security and personal activity follow-ups
-- (WS-SESSION-ACTIVITY-MANAGEMENT follow-up, product-owner directed).
--   1. Governed activity identifier registry, replacing the table check.
--   2. Scheduled retention: a maintenance role that may only prune.
--   3. New-device sign-in alerts and administrator sign-out notices, in the
--      always-emailed "security" message class.
--   4. Administrator sign-out of every session of a person they manage.
--   5. Recent identity confirmation for sensitive self-service commands.
--   6. Organization idle limit for sessions on unmanaged devices.
--   7. Per-session activity readback and a personal activity export.
--   8. Anonymizing a person deletes their activity and sign-in devices.

-- ---------------------------------------------------------------------------
-- 1. Activity identifier registry
-- ---------------------------------------------------------------------------

-- A page row allows page views of that page; an action row allows that action
-- on that page. Identifiers are authored names, never routes, labels or data.
CREATE TABLE public.product_activity_identifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('page', 'action')),
  page_id text NOT NULL CHECK (page_id ~ '^[a-z][a-z0-9._-]{0,95}$'),
  identifier text NOT NULL CHECK (length(identifier) <= 96),
  UNIQUE (kind, page_id, identifier),
  CHECK ((kind = 'page' AND identifier = page_id)
    OR (kind = 'action' AND identifier ~ '^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$'))
);
REVOKE ALL ON public.product_activity_identifiers FROM PUBLIC, becomuna_app;

INSERT INTO public.product_activity_identifiers(kind, page_id, identifier) VALUES
  ('page', 'me.activity', 'me.activity'),
  ('page', 'me.settings', 'me.settings'),
  ('page', 'me.events', 'me.events'),
  ('page', 'me.calendar', 'me.calendar'),
  ('page', 'me.calendar.events.new', 'me.calendar.events.new'),
  ('page', 'me.calendar.events.by-event-id', 'me.calendar.events.by-event-id'),
  ('action', 'me.activity', 'me.activity.previous'),
  ('action', 'me.activity', 'me.activity.next'),
  ('action', 'me.activity', 'me.activity.refresh'),
  ('action', 'me.activity', 'me.activity.export'),
  ('action', 'me.activity', 'me.activity.clear'),
  ('action', 'me.settings', 'me.settings.sessions.show-activity'),
  ('action', 'me.calendar', 'me.calendar.previous'),
  ('action', 'me.calendar', 'me.calendar.next'),
  ('action', 'me.calendar', 'me.calendar.today'),
  ('action', 'me.calendar', 'me.calendar.refresh'),
  ('action', 'me.calendar', 'me.calendar.download'),
  ('action', 'me.calendar', 'me.calendar.new-appointment');

ALTER TABLE public.product_activity_events
  DROP CONSTRAINT product_activity_events_check;

-- Every stored observation must name a registered page, and an action must be
-- registered for its page.
CREATE FUNCTION becomuna_auth.require_registered_product_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT (
    (NEW.event_kind = 'page_view' AND NEW.action_id IS NULL AND EXISTS (
      SELECT 1 FROM public.product_activity_identifiers i
      WHERE i.kind = 'page' AND i.page_id = NEW.page_id AND i.identifier = NEW.page_id))
    OR (NEW.event_kind = 'action' AND NEW.action_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.product_activity_identifiers i
      WHERE i.kind = 'action' AND i.page_id = NEW.page_id AND i.identifier = NEW.action_id))
  ) THEN
    RAISE EXCEPTION 'unregistered activity identifier' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_registered_product_activity() FROM PUBLIC;
CREATE TRIGGER require_registered_product_activity
  BEFORE INSERT OR UPDATE ON public.product_activity_events
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.require_registered_product_activity();

-- ---------------------------------------------------------------------------
-- 2. Scheduled retention
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'becomuna_activity_maintenance') THEN
    CREATE ROLE becomuna_activity_maintenance NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

-- Sign-in device records not seen for a year are removed with the activity
-- pass, so an old device sign-in is alerted again.
CREATE FUNCTION becomuna_auth.prune_stale_sign_in_devices(p_limit integer DEFAULT 200)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_count integer;
BEGIN
  WITH stale AS (
    SELECT d.id FROM public.account_sign_in_devices d
    WHERE d.last_seen_at < clock_timestamp() - interval '365 days'
    ORDER BY d.last_seen_at
    LIMIT greatest(1, least(coalesce(p_limit, 200), 1000))
    FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM public.account_sign_in_devices d USING stale s
    WHERE d.id = s.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM removed;
  RETURN v_count;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Sign-in devices and security notifications
-- ---------------------------------------------------------------------------

-- A browser keeps a random device marker and sends it at sign-in; only its
-- SHA-256 digest is stored. No address, user agent or location is kept.
CREATE TABLE public.account_sign_in_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id),
  device_digest text NOT NULL CHECK (device_digest ~ '^[0-9a-f]{64}$'),
  first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (account_id, device_digest),
  CHECK (last_seen_at >= first_seen_at)
);
CREATE INDEX account_sign_in_devices_last_seen
  ON public.account_sign_in_devices(last_seen_at);
REVOKE ALL ON public.account_sign_in_devices FROM PUBLIC, becomuna_app;

REVOKE ALL ON FUNCTION becomuna_auth.prune_stale_sign_in_devices(integer) FROM PUBLIC;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_activity_maintenance;
GRANT EXECUTE ON FUNCTION becomuna_auth.prune_expired_product_activity(integer),
  becomuna_auth.prune_stale_sign_in_devices(integer) TO becomuna_activity_maintenance;

-- Called by the API in the transaction that opened the session. Records the
-- device and, when the account has signed in before and this device is new
-- (or sent no marker), notifies the person once for this session. An
-- account's first recorded device is learned silently, including accounts
-- that signed in before devices were recorded.
CREATE FUNCTION becomuna_auth.record_sign_in_device(
  p_session uuid, p_device_digest text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_session public.auth_sessions%ROWTYPE;
  v_known boolean;
  v_learning boolean;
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
      DO UPDATE SET last_seen_at = greatest(EXCLUDED.last_seen_at, account_sign_in_devices.last_seen_at);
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
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_sign_in_device(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_sign_in_device(uuid, text) TO becomuna_app;

-- Account security notices are the "security" message class of the
-- notification channel standard (0122): always emailed, even once read or
-- dismissed, and never a preference. As 0122 with the two events added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      END
  END
$$;

-- As 0120 with the two account security titles added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;

-- ---------------------------------------------------------------------------
-- 4. Administrator sign-out
-- ---------------------------------------------------------------------------

-- Signs a person out of every session. The caller acts in their own context
-- and must manage the organization over at least one of the person's role
-- assignments there, the rule organization access suspension uses. Each
-- revoked session gets one audit row; the person is told once.
CREATE FUNCTION becomuna_auth.sign_out_organization_person(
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

-- ---------------------------------------------------------------------------
-- 5. Recent identity confirmation
-- ---------------------------------------------------------------------------

CREATE TABLE public.auth_session_confirmations (
  session_id uuid PRIMARY KEY REFERENCES public.auth_sessions(id),
  confirmed_at timestamptz NOT NULL,
  method text NOT NULL CHECK (method IN ('password', 'email_otp'))
);
REVOKE ALL ON public.auth_session_confirmations FROM PUBLIC, becomuna_app;

-- How the calling session's person can confirm their identity: the native
-- credential's hash (verified by the API, as at sign-in) and its email for a
-- confirmation code. No row when the account has no native credential.
CREATE FUNCTION becomuna_auth.current_session_confirmation_target(
  p_session uuid, p_digest text
) RETURNS TABLE(email text, credential_hash text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT c.email, c.credential_hash
  FROM public.native_access_credentials c
  WHERE c.account_id = v_principal.account_id AND c.disabled_at IS NULL
    AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.current_session_confirmation_target(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.current_session_confirmation_target(uuid,text) TO becomuna_app;

-- Recorded by the API only after it verified the access code or consumed a
-- confirmation email code for the session's own account.
CREATE FUNCTION becomuna_auth.confirm_current_session(
  p_session uuid, p_digest text, p_method text
) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record; v_at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  INSERT INTO public.auth_session_confirmations(session_id, confirmed_at, method)
  VALUES (p_session, v_at, p_method)
  ON CONFLICT (session_id) DO UPDATE SET confirmed_at = EXCLUDED.confirmed_at,
    method = EXCLUDED.method;
  RETURN v_at;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.confirm_current_session(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.confirm_current_session(uuid,text,text) TO becomuna_app;

-- A session counts as recently confirmed for ten minutes after sign-in or
-- after an explicit confirmation.
CREATE FUNCTION becomuna_auth.session_recently_confirmed(p_session uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.auth_sessions s
    WHERE s.id = p_session
      AND s.authenticated_at >= clock_timestamp() - interval '10 minutes')
  OR EXISTS (
    SELECT 1 FROM public.auth_session_confirmations c
    WHERE c.session_id = p_session
      AND c.confirmed_at >= clock_timestamp() - interval '10 minutes')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_recently_confirmed(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.current_session_confirmation(
  p_session uuid, p_digest text
) RETURNS TABLE(confirmed boolean, confirmed_until timestamptz, can_confirm_with_password boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT
    becomuna_auth.session_recently_confirmed(p_session),
    (SELECT greatest(s.authenticated_at, coalesce(c.confirmed_at, s.authenticated_at))
       + interval '10 minutes'
     FROM public.auth_sessions s
     LEFT JOIN public.auth_session_confirmations c ON c.session_id = s.id
     WHERE s.id = p_session),
    EXISTS (SELECT 1 FROM public.native_access_credentials c
      WHERE c.account_id = v_principal.account_id AND c.disabled_at IS NULL
        AND (c.expires_at IS NULL OR c.expires_at > clock_timestamp()));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.current_session_confirmation(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.current_session_confirmation(uuid,text) TO becomuna_app;

-- As 0099, now requiring a recent confirmation.
CREATE OR REPLACE FUNCTION becomuna_auth.revoke_other_account_sessions(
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
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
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

-- As 0111, now requiring a recent confirmation.
CREATE OR REPLACE FUNCTION becomuna_auth.erase_my_product_activity(p_session uuid, p_digest text)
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
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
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

-- ---------------------------------------------------------------------------
-- 6. Organization idle limit
-- ---------------------------------------------------------------------------

CREATE TABLE public.organization_session_policies (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id),
  idle_timeout_minutes integer NOT NULL CHECK (idle_timeout_minutes BETWEEN 5 AND 1440),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.organization_session_policies FROM PUBLIC, becomuna_app;

-- The strictest idle limit among organizations where the person holds a
-- current role assignment; NULL when none sets one.
CREATE FUNCTION becomuna_auth.person_idle_timeout_minutes(p_person uuid, p_at timestamptz)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT min(p.idle_timeout_minutes)
  FROM public.organization_session_policies p
  WHERE EXISTS (
    SELECT 1 FROM public.role_assignments ra
    WHERE ra.person_id = p_person AND ra.revoked_at IS NULL
      AND ra.valid_from <= p_at AND (ra.valid_to IS NULL OR ra.valid_to > p_at)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p.organization_id)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.person_idle_timeout_minutes(uuid,timestamptz) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.organization_session_policy(p_organization uuid)
RETURNS TABLE(idle_timeout_minutes integer, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT p.idle_timeout_minutes, p.updated_at
  FROM public.organization_session_policies p WHERE p.organization_id = p_organization;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_session_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_session_policy(uuid) TO becomuna_app;

-- NULL removes the limit. One audit row per change.
CREATE FUNCTION becomuna_auth.set_organization_session_policy(
  p_session uuid, p_digest text, p_organization uuid, p_idle_timeout_minutes integer
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_principal record; v_context uuid;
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
  IF p_idle_timeout_minutes IS NOT NULL
     AND p_idle_timeout_minutes NOT BETWEEN 5 AND 1440 THEN
    RAISE EXCEPTION 'idle limit out of range' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=v_principal.grant_id;
  IF p_idle_timeout_minutes IS NULL THEN
    DELETE FROM public.organization_session_policies WHERE organization_id = p_organization;
  ELSE
    INSERT INTO public.organization_session_policies(organization_id, idle_timeout_minutes, updated_by)
    VALUES (p_organization, p_idle_timeout_minutes, v_principal.actor_person_id)
    ON CONFLICT (organization_id) DO UPDATE SET
      idle_timeout_minutes = EXCLUDED.idle_timeout_minutes,
      updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp();
  END IF;
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'organization.session_policy.changed','organization',
    p_organization,clock_timestamp(),
    jsonb_build_object('idleTimeoutMinutes',p_idle_timeout_minutes),
    p_session,v_principal.actor_person_id,v_context
  );
  RETURN p_idle_timeout_minutes;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_organization_session_policy(uuid,text,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_organization_session_policy(uuid,text,uuid,integer) TO becomuna_app;

-- As the canonical definition, with the organization idle limit applied to
-- sessions that are not on a registered device.
CREATE OR REPLACE FUNCTION public.session_status(p_session uuid, p_at timestamptz)
RETURNS TABLE (allowed boolean, code text, detail text, represented_person_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  ctx auth_session_contexts%ROWTYPE;
  org_idle integer;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session;
  IF NOT FOUND THEN
    allowed := false; code := 'session_missing';
    detail := 'No auth session matches the requested id.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF sess.revoked_at IS NOT NULL AND sess.revoked_at <= p_at THEN
    allowed := false; code := 'session_revoked';
    detail := 'The auth session is revoked.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_at < sess.authenticated_at OR p_at > sess.expires_at THEN
    allowed := false; code := 'session_expired';
    detail := 'The auth session is outside its authenticated interval.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT * INTO ctx
  FROM auth_session_contexts c
  WHERE c.session_id = p_session
    AND c.valid_from <= p_at
    AND (c.ended_at IS NULL OR c.ended_at > p_at)
    AND (c.valid_to IS NULL OR c.valid_to > p_at)
  ORDER BY c.valid_from DESC
  LIMIT 1;
  IF NOT FOUND THEN
    allowed := false; code := 'context_missing';
    detail := 'The auth session has no open representation at this time.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.id = sess.self_grant_id AND g.account_id = sess.account_id
      AND g.person_id = sess.actor_person_id AND g.grant_kind = 'self'
      AND g.valid_from <= p_at AND (g.valid_to IS NULL OR g.valid_to > p_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > p_at)
  ) OR NOT EXISTS (
    SELECT 1 FROM accounts a WHERE a.id = sess.account_id AND a.status = 'active'
  ) THEN
    allowed := false; code := 'actor_grant_invalid'; detail := 'The authenticated account or actor grant is no longer valid.';
    represented_person_id := NULL; RETURN NEXT; RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.id = ctx.representation_grant_id AND g.account_id = sess.account_id
      AND g.person_id = ctx.represented_person_id AND g.grant_kind = ctx.grant_kind
      AND g.valid_from <= p_at AND (g.valid_to IS NULL OR g.valid_to > p_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > p_at)
  ) THEN
    allowed := false; code := 'representation_grant_invalid'; detail := 'The representation grant is no longer valid.';
    represented_person_id := NULL; RETURN NEXT; RETURN;
  END IF;
  IF sess.registered_device_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM site_device_registrations dev JOIN site_device_policies pol ON pol.site_id=dev.site_id
      WHERE dev.id=sess.registered_device_id AND pol.id=sess.device_policy_id AND dev.state='active'
        AND pol.valid_from<=p_at AND (pol.valid_to IS NULL OR pol.valid_to>p_at)
        AND pol.allowed_categories ? dev.category
    ) THEN
      allowed:=false; code:='device_not_authorized'; detail:='The registered device or policy is not active.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM site_device_policies pol WHERE pol.id=sess.device_policy_id
      AND p_at>=sess.last_activity_at+make_interval(mins=>pol.idle_timeout_minutes)) THEN
      allowed:=false; code:='session_idle'; detail:='The device session exceeded its idle limit.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
  ELSE
    org_idle := becomuna_auth.person_idle_timeout_minutes(sess.actor_person_id, p_at);
    IF org_idle IS NOT NULL
       AND p_at >= sess.last_activity_at + make_interval(mins => org_idle) THEN
      allowed:=false; code:='session_idle'; detail:='The session exceeded its organization idle limit.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
  END IF;
  allowed := true; code := 'allowed';
  detail := 'The session is open for the represented person.';
  represented_person_id := ctx.represented_person_id;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.session_status(uuid, timestamptz) FROM PUBLIC;

-- As 0099, reporting the organization idle limit for unmanaged sessions.
CREATE OR REPLACE FUNCTION becomuna_auth.current_session_idle_state(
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
  SELECT x.last_activity_at, x.timeout,
    x.last_activity_at + make_interval(mins => x.timeout)
  FROM (
    SELECT s.last_activity_at,
      CASE WHEN s.registered_device_id IS NOT NULL THEN pol.idle_timeout_minutes
        ELSE becomuna_auth.person_idle_timeout_minutes(s.actor_person_id, clock_timestamp())
      END AS timeout
    FROM public.auth_sessions s
    LEFT JOIN public.site_device_policies pol
      ON s.registered_device_id IS NOT NULL AND pol.id = s.device_policy_id
    WHERE s.id = p_session
  ) x;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Per-session activity and export
-- ---------------------------------------------------------------------------

-- The most recent observations of one of the caller's own sessions, so a
-- person can recognize what an unfamiliar session did.
CREATE FUNCTION becomuna_auth.list_my_session_activity(
  p_session uuid, p_digest text, p_target uuid, p_limit integer
) RETURNS TABLE(id uuid, event_kind text, page_id text, action_id text, received_at timestamptz)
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
  IF NOT EXISTS (
    SELECT 1 FROM public.auth_sessions s
    WHERE s.id = p_target AND s.account_id = v_principal.account_id
      AND s.actor_person_id = v_principal.actor_person_id
  ) THEN
    RAISE EXCEPTION 'session not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT e.id, e.event_kind, e.page_id, e.action_id, e.received_at
  FROM public.product_activity_events e
  WHERE e.auth_session_id = p_target AND e.actor_person_id = v_principal.actor_person_id
  ORDER BY e.received_at DESC, e.id DESC
  LIMIT greatest(1, least(coalesce(p_limit, 10), 50));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_session_activity(uuid,text,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_session_activity(uuid,text,uuid,integer) TO becomuna_app;

-- Every retained observation of the caller, oldest first, with one audit row.
-- Retention keeps this bounded; the cap is a safeguard.
CREATE FUNCTION becomuna_auth.export_my_product_activity(p_session uuid, p_digest text)
RETURNS TABLE(id uuid, auth_session_id uuid, event_kind text, page_id text,
  action_id text, received_at timestamptz)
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
  SELECT count(*)::integer INTO v_count FROM public.product_activity_events e
    WHERE e.actor_person_id = v_principal.actor_person_id;
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'product_activity.exported','person',
    v_principal.actor_person_id,clock_timestamp(),
    jsonb_build_object('count',least(v_count,20000)),
    p_session,v_principal.actor_person_id,v_context
  );
  RETURN QUERY SELECT e.id, e.auth_session_id, e.event_kind, e.page_id, e.action_id, e.received_at
  FROM public.product_activity_events e
  WHERE e.actor_person_id = v_principal.actor_person_id
  ORDER BY e.received_at, e.id
  LIMIT 20000;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.export_my_product_activity(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.export_my_product_activity(uuid,text) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 8. Anonymization
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.erase_anonymized_person_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  DELETE FROM public.product_activity_events e WHERE e.actor_person_id = NEW.id;
  DELETE FROM public.account_sign_in_devices d
  WHERE d.account_id IN (
    SELECT g.account_id FROM public.account_person_grants g
    WHERE g.person_id = NEW.id AND g.grant_kind = 'self');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.erase_anonymized_person_activity() FROM PUBLIC;
CREATE TRIGGER erase_anonymized_person_activity
  AFTER UPDATE OF status ON public.persons
  FOR EACH ROW
  WHEN (NEW.status = 'anonymized' AND OLD.status IS DISTINCT FROM 'anonymized')
  EXECUTE FUNCTION becomuna_auth.erase_anonymized_person_activity();
