-- Account self-service settings (product-owner directed, December 18 2026).
--
-- Everything here acts on the signed-in person's own account, in their own
-- self context; a delegated or represented context is refused.
--   1. Personal information: name, preferred name and phone, read and
--      changed by the person.
--   2. Changing the sign-in email: a one-time code goes to the new address;
--      its redemption switches the native credential, the native identity and
--      the verified email contact together. An address another account uses
--      is refused.
--   3. Changing the password while signed in, optionally signing out every
--      other session.
--   4. Opt-in two-step verification: password sign-in then also needs a
--      one-time code emailed to the sign-in address. It reuses the existing
--      auth_challenges table with its 'step_up' purpose.
--   5. Display, regional and accessibility preferences.
--   6. A record of each personal data export.
--   7. Requesting and cancelling account closure, with a 30-day grace period.
--      Carrying out the closure is not part of this migration.
--
-- Each change is recorded in audit_events with the session and context that
-- made it. Codes are stored only as an HMAC, never in clear.
--
-- Only adds tables and functions; no existing command or read changes.

-- ---------------------------------------------------------------------------
-- 0. The self-service principal
-- ---------------------------------------------------------------------------

-- The calling session's account, person and open context. Raises unless the
-- session is the caller's own and is in its self context.
CREATE FUNCTION becomuna_auth.account_self_service_principal(
  p_session uuid, p_digest text
) RETURNS TABLE(account_id uuid, person_id uuid, context_id uuid)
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
  account_id := v_principal.account_id;
  person_id := v_principal.actor_person_id;
  SELECT c.id INTO context_id FROM public.auth_session_contexts c
    WHERE c.session_id = p_session AND c.ended_at IS NULL
      AND c.representation_grant_id = v_principal.grant_id
    ORDER BY c.valid_from DESC LIMIT 1;
  IF context_id IS NULL THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.account_self_service_principal(uuid,text) FROM PUBLIC, becomuna_app;

-- One audit row for an account self-service event of the calling session.
CREATE FUNCTION becomuna_auth.record_account_self_service_event(
  p_session uuid, p_person uuid, p_context uuid, p_action text, p_details jsonb
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),p_person,p_action,'person',p_person,clock_timestamp(),
    coalesce(p_details,'{}'::jsonb),p_session,p_person,p_context
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_account_self_service_event(uuid,uuid,uuid,text,jsonb) FROM PUBLIC, becomuna_app;

-- Whether an email address is free for this account: no other account's
-- native credential or native identity uses it and no pending invitation
-- reserves it for someone else.
CREATE FUNCTION becomuna_auth.account_email_available(p_email text, p_account uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT NOT EXISTS (
      SELECT 1 FROM public.native_access_credentials c
      WHERE c.email = p_email AND c.account_id <> p_account)
    AND NOT EXISTS (
      SELECT 1 FROM public.auth_identities i
      WHERE i.issuer = 'urn:becomuna:native' AND i.subject = p_email
        AND i.account_id <> p_account)
    AND NOT EXISTS (
      SELECT 1 FROM public.native_access_invitations i
      WHERE i.email = p_email AND i.account_id <> p_account
        AND i.accepted_at IS NULL AND i.revoked_at IS NULL
        AND i.expires_at > clock_timestamp())
$$;
REVOKE ALL ON FUNCTION becomuna_auth.account_email_available(text,uuid) FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Personal information
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.my_personal_information(p_session uuid, p_digest text)
RETURNS TABLE(
  given_name text, family_name text, preferred_name text, phone text,
  email text, has_password boolean,
  pending_email text, pending_email_expires_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  RETURN QUERY
  SELECT p.given_name, p.family_name, p.preferred_name,
    (SELECT pc.value FROM public.person_contacts pc
      WHERE pc.person_id = p.id AND pc.kind = 'phone'
      ORDER BY pc.created_at DESC, pc.id LIMIT 1),
    coalesce(
      (SELECT c.email FROM public.native_access_credentials c WHERE c.account_id = v_self.account_id),
      (SELECT lower(btrim(pc.value)) FROM public.person_contacts pc
        WHERE pc.person_id = p.id AND pc.kind = 'email' AND pc.verified_at IS NOT NULL
        ORDER BY pc.verified_at DESC, pc.id LIMIT 1)),
    EXISTS (SELECT 1 FROM public.native_access_credentials c
      WHERE c.account_id = v_self.account_id AND c.disabled_at IS NULL),
    e.new_email, e.expires_at
  FROM public.persons p
  LEFT JOIN LATERAL (
    SELECT x.new_email, x.expires_at FROM public.account_email_changes x
    WHERE x.account_id = v_self.account_id AND x.consumed_at IS NULL
      AND x.revoked_at IS NULL AND x.expires_at > clock_timestamp()
      AND x.failed_attempts < 5
    ORDER BY x.created_at DESC LIMIT 1
  ) e ON true
  WHERE p.id = v_self.person_id;
END $$;

-- Replaces the person's name, preferred name and phone. A NULL preferred
-- name or phone removes it. Returns the names of the fields that changed.
CREATE FUNCTION becomuna_auth.set_my_personal_information(
  p_session uuid, p_digest text,
  p_given_name text, p_family_name text, p_preferred_name text, p_phone text
) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_self record;
  v_person public.persons%ROWTYPE;
  v_given text := btrim(p_given_name);
  v_family text := btrim(p_family_name);
  v_preferred text := NULLIF(btrim(coalesce(p_preferred_name, '')), '');
  v_phone text := NULLIF(btrim(coalesce(p_phone, '')), '');
  v_current_phone text;
  v_changed text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF v_given IS NULL OR length(v_given) NOT BETWEEN 1 AND 80
     OR v_family IS NULL OR length(v_family) NOT BETWEEN 1 AND 80
     OR (v_preferred IS NOT NULL AND length(v_preferred) > 80)
     OR (v_phone IS NOT NULL AND (
       v_phone !~ '^\+?\(?[0-9][0-9 ().-]{5,30}[0-9]$'
       OR length(regexp_replace(v_phone, '[^0-9]', '', 'g')) NOT BETWEEN 7 AND 15)) THEN
    RAISE EXCEPTION 'personal information is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT * INTO v_person FROM public.persons p WHERE p.id = v_self.person_id FOR UPDATE;
  IF v_person.given_name IS DISTINCT FROM v_given THEN v_changed := array_append(v_changed, 'givenName'); END IF;
  IF v_person.family_name IS DISTINCT FROM v_family THEN v_changed := array_append(v_changed, 'familyName'); END IF;
  IF v_person.preferred_name IS DISTINCT FROM v_preferred THEN v_changed := array_append(v_changed, 'preferredName'); END IF;
  IF cardinality(v_changed) > 0 THEN
    UPDATE public.persons SET given_name = v_given, family_name = v_family,
      preferred_name = v_preferred
    WHERE id = v_self.person_id;
  END IF;
  SELECT pc.value INTO v_current_phone FROM public.person_contacts pc
    WHERE pc.person_id = v_self.person_id AND pc.kind = 'phone'
    ORDER BY pc.created_at DESC, pc.id LIMIT 1;
  IF v_current_phone IS DISTINCT FROM v_phone
     OR (SELECT count(*) FROM public.person_contacts pc
          WHERE pc.person_id = v_self.person_id AND pc.kind = 'phone') > 1 THEN
    -- The person keeps one phone number. Phone contacts are never a sign-in
    -- or challenge destination, so replacing them removes no proof.
    DELETE FROM public.person_contacts pc
      WHERE pc.person_id = v_self.person_id AND pc.kind = 'phone'
        AND pc.value IS DISTINCT FROM v_phone
        AND NOT EXISTS (SELECT 1 FROM public.auth_challenges a WHERE a.contact_id = pc.id);
    IF v_phone IS NOT NULL THEN
      INSERT INTO public.person_contacts(id, person_id, kind, value, verified_at)
      VALUES (gen_random_uuid(), v_self.person_id, 'phone', v_phone, NULL)
      ON CONFLICT (person_id, kind, value) DO NOTHING;
    END IF;
    IF v_current_phone IS DISTINCT FROM v_phone THEN
      v_changed := array_append(v_changed, 'phone');
    END IF;
  END IF;
  IF cardinality(v_changed) > 0 THEN
    PERFORM becomuna_auth.record_account_self_service_event(
      p_session, v_self.person_id, v_self.context_id,
      'account.personal_information.changed', jsonb_build_object('fields', to_jsonb(v_changed)));
  END IF;
  RETURN v_changed;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Changing the sign-in email
-- ---------------------------------------------------------------------------

CREATE TABLE public.account_email_changes (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  account_id uuid NOT NULL REFERENCES public.accounts(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  requested_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
  previous_email text NOT NULL,
  new_email text NOT NULL,
  token_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT account_email_changes_new_email_check CHECK (new_email = lower(btrim(new_email)) AND length(new_email) BETWEEN 3 AND 254),
  CONSTRAINT account_email_changes_distinct_check CHECK (new_email <> previous_email),
  CONSTRAINT account_email_changes_token_digest_check CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT account_email_changes_failed_attempts_check CHECK (failed_attempts BETWEEN 0 AND 5),
  CONSTRAINT account_email_changes_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT account_email_changes_outcome_check CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX account_email_changes_account_id ON public.account_email_changes(account_id);
CREATE INDEX account_email_changes_expires_at ON public.account_email_changes(expires_at);
REVOKE ALL ON public.account_email_changes FROM PUBLIC, becomuna_app;

-- Records a change of the sign-in email to p_new_email and returns the
-- outcome: 'issued' (send the code), 'unchanged', 'in_use', 'no_password'
-- or 'rate_limited'. Needs a recent confirmation of the calling session.
CREATE FUNCTION becomuna_auth.request_my_email_change(
  p_session uuid, p_digest text, p_id uuid, p_new_email text, p_token_digest text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_self record;
  v_email text := lower(btrim(p_new_email));
  v_credential public.native_access_credentials%ROWTYPE;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF p_id IS NULL OR v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR length(v_email) > 254
     OR p_token_digest IS NULL OR p_token_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'email change is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO v_credential FROM public.native_access_credentials c
    WHERE c.account_id = v_self.account_id AND c.disabled_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'no_password';
  END IF;
  IF v_credential.email = v_email THEN
    RETURN 'unchanged';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-email:' || v_email, 0));
  IF NOT becomuna_auth.account_email_available(v_email, v_self.account_id) THEN
    RETURN 'in_use';
  END IF;
  IF (SELECT count(*) FROM public.account_email_changes x
       WHERE x.account_id = v_self.account_id
         AND x.created_at > clock_timestamp() - interval '1 hour') >= 5 THEN
    RETURN 'rate_limited';
  END IF;
  UPDATE public.account_email_changes SET revoked_at = clock_timestamp()
    WHERE account_id = v_self.account_id AND consumed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.account_email_changes(
    id, account_id, person_id, requested_session_id, previous_email, new_email,
    token_digest, expires_at)
  VALUES (p_id, v_self.account_id, v_self.person_id, p_session, v_credential.email,
    v_email, p_token_digest, clock_timestamp() + interval '10 minutes');
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id,
    'account.email_change.requested', jsonb_build_object('emailChangeId', p_id));
  RETURN 'issued';
END $$;

-- Redeems an email change code. Returns 'changed' with both addresses,
-- 'rejected' (unknown, expired, used up or wrong code; a wrong code is
-- counted) or 'in_use' (another account took the address meanwhile).
CREATE FUNCTION becomuna_auth.confirm_my_email_change(
  p_session uuid, p_digest text, p_id uuid, p_token_digest text
) RETURNS TABLE(outcome text, previous_email text, new_email text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_self record;
  v_change public.account_email_changes%ROWTYPE;
  v_credential public.native_access_credentials%ROWTYPE;
  v_at timestamptz;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  SELECT * INTO v_change FROM public.account_email_changes x
    WHERE x.id = p_id AND x.account_id = v_self.account_id
      AND x.consumed_at IS NULL AND x.revoked_at IS NULL
    FOR UPDATE;
  v_at := clock_timestamp();
  IF NOT FOUND OR v_change.expires_at <= v_at OR v_change.failed_attempts >= 5 THEN
    outcome := 'rejected';
    RETURN NEXT;
    RETURN;
  END IF;
  IF v_change.token_digest IS DISTINCT FROM p_token_digest THEN
    UPDATE public.account_email_changes SET failed_attempts = failed_attempts + 1 WHERE id = p_id;
    outcome := 'rejected';
    RETURN NEXT;
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-email:' || v_change.new_email, 0));
  SELECT * INTO v_credential FROM public.native_access_credentials c
    WHERE c.account_id = v_self.account_id AND c.disabled_at IS NULL
    FOR UPDATE;
  IF NOT FOUND OR v_credential.email IS DISTINCT FROM v_change.previous_email THEN
    UPDATE public.account_email_changes SET revoked_at = v_at WHERE id = p_id;
    outcome := 'rejected';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT becomuna_auth.account_email_available(v_change.new_email, v_self.account_id) THEN
    UPDATE public.account_email_changes SET revoked_at = v_at WHERE id = p_id;
    outcome := 'in_use';
    RETURN NEXT;
    RETURN;
  END IF;
  -- Codes sent to the previous address no longer prove this account.
  UPDATE public.auth_challenges SET revoked_at = v_at
    WHERE account_id = v_self.account_id AND purpose IN ('recovery', 'step_up')
      AND consumed_at IS NULL AND revoked_at IS NULL;
  UPDATE public.native_access_credentials SET email = v_change.new_email, updated_at = v_at
    WHERE id = v_credential.id;
  UPDATE public.auth_identities SET subject = v_change.new_email
    WHERE account_id = v_self.account_id AND issuer = 'urn:becomuna:native'
      AND subject = v_change.previous_email;
  -- The previous address stays on the person as an unverified contact, so it
  -- no longer receives sign-in codes or notification email.
  UPDATE public.person_contacts SET verified_at = NULL
    WHERE person_id = v_self.person_id AND kind = 'email'
      AND lower(btrim(value)) = v_change.previous_email;
  INSERT INTO public.person_contacts(id, person_id, kind, value, verified_at)
  VALUES (gen_random_uuid(), v_self.person_id, 'email', v_change.new_email, v_at)
  ON CONFLICT (person_id, kind, value) DO UPDATE SET verified_at = EXCLUDED.verified_at;
  UPDATE public.account_email_changes SET consumed_at = v_at WHERE id = p_id;
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id,
    'account.email.changed', jsonb_build_object('emailChangeId', p_id));
  outcome := 'changed';
  previous_email := v_change.previous_email;
  new_email := v_change.new_email;
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Changing the password
-- ---------------------------------------------------------------------------

-- The calling account's native credential, for the API to verify the current
-- password. No row when the account has none.
CREATE FUNCTION becomuna_auth.my_password_credential(p_session uuid, p_digest text)
RETURNS TABLE(email text, credential_hash text, disabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  RETURN QUERY SELECT c.email, c.credential_hash, c.disabled_at IS NOT NULL
    FROM public.native_access_credentials c WHERE c.account_id = v_self.account_id;
END $$;

-- Replaces the password with p_new_hash. p_verified_hash is the credential
-- hash the API verified the current password against; the change applies
-- only while it is still current. An account without a password sets its
-- first one with p_verified_hash NULL after a recent confirmation; its
-- verified email becomes the sign-in email. Optionally signs out every other
-- session of the account. Returns the outcome and how many were signed out.
CREATE FUNCTION becomuna_auth.change_my_password(
  p_session uuid, p_digest text, p_verified_hash text, p_new_hash text,
  p_sign_out_others boolean, p_credential uuid, p_identity uuid
) RETURNS TABLE(outcome text, revoked_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_self record;
  v_credential public.native_access_credentials%ROWTYPE;
  v_email text;
  v_at timestamptz := clock_timestamp();
  v_first boolean := false;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF p_new_hash IS NULL OR p_new_hash !~ '^scrypt\$' OR length(p_new_hash) > 512 THEN
    RAISE EXCEPTION 'password is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT * INTO v_credential FROM public.native_access_credentials c
    WHERE c.account_id = v_self.account_id FOR UPDATE;
  IF FOUND THEN
    IF v_credential.disabled_at IS NOT NULL THEN
      outcome := 'disabled'; revoked_count := 0; RETURN NEXT; RETURN;
    END IF;
    IF p_verified_hash IS NULL OR v_credential.credential_hash IS DISTINCT FROM p_verified_hash THEN
      outcome := 'stale'; revoked_count := 0; RETURN NEXT; RETURN;
    END IF;
    UPDATE public.native_access_credentials
      SET credential_hash = p_new_hash, updated_at = v_at, expires_at = v_at + interval '365 days'
      WHERE id = v_credential.id;
  ELSE
    IF p_verified_hash IS NOT NULL THEN
      outcome := 'stale'; revoked_count := 0; RETURN NEXT; RETURN;
    END IF;
    IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
      RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
    END IF;
    IF p_credential IS NULL OR p_identity IS NULL THEN
      RAISE EXCEPTION 'password is not valid' USING ERRCODE='invalid_parameter_value';
    END IF;
    SELECT lower(btrim(pc.value)) INTO v_email FROM public.person_contacts pc
      WHERE pc.person_id = v_self.person_id AND pc.kind = 'email' AND pc.verified_at IS NOT NULL
      ORDER BY pc.verified_at DESC, pc.id LIMIT 1;
    IF v_email IS NULL THEN
      outcome := 'no_email'; revoked_count := 0; RETURN NEXT; RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('account-email:' || v_email, 0));
    IF NOT becomuna_auth.account_email_available(v_email, v_self.account_id) THEN
      outcome := 'in_use'; revoked_count := 0; RETURN NEXT; RETURN;
    END IF;
    INSERT INTO public.native_access_credentials(id, account_id, email, credential_hash, expires_at)
    VALUES (p_credential, v_self.account_id, v_email, p_new_hash, v_at + interval '365 days');
    INSERT INTO public.auth_identities(id, account_id, issuer, subject)
    VALUES (p_identity, v_self.account_id, 'urn:becomuna:native', v_email)
    ON CONFLICT (issuer, subject) DO NOTHING;
    v_first := true;
  END IF;
  -- A pending two-step sign-in was proven with the previous password.
  UPDATE public.auth_challenges SET revoked_at = v_at
    WHERE account_id = v_self.account_id AND purpose = 'step_up'
      AND consumed_at IS NULL AND revoked_at IS NULL;
  revoked_count := 0;
  IF coalesce(p_sign_out_others, true) THEN
    WITH revoked AS (
      UPDATE public.auth_sessions s SET revoked_at = v_at
      WHERE s.account_id = v_self.account_id AND s.actor_person_id = v_self.person_id
        AND s.id <> p_session AND s.revoked_at IS NULL AND s.expires_at > v_at
      RETURNING s.id
    ), audited AS (
      INSERT INTO public.audit_events(
        id,actor_id,action,object_type,object_id,occurred_at,details,
        auth_session_id,represented_person_id,session_context_id
      )
      SELECT gen_random_uuid(),v_self.person_id,'auth_session.revoked','auth_session',
        r.id,v_at,'{"scope":"password_change"}'::jsonb,p_session,
        v_self.person_id,v_self.context_id
      FROM revoked r
      RETURNING 1
    )
    SELECT count(*)::integer INTO revoked_count FROM audited;
  END IF;
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id, 'account.password.changed',
    jsonb_build_object('firstPassword', v_first, 'revokedCount', revoked_count));
  outcome := 'changed';
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Two-step verification
-- ---------------------------------------------------------------------------

-- Present while the account has two-step verification on. Turning it off
-- removes the row; audit_events keeps the history.
CREATE TABLE public.account_two_step_settings (
  account_id uuid PRIMARY KEY REFERENCES public.accounts(id),
  method text NOT NULL DEFAULT 'email_otp',
  enabled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  enabled_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
  CONSTRAINT account_two_step_settings_method_check CHECK (method = 'email_otp')
);
REVOKE ALL ON public.account_two_step_settings FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.my_two_step_verification(p_session uuid, p_digest text)
RETURNS TABLE(enabled boolean, method text, enabled_at timestamptz, available boolean, email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  RETURN QUERY SELECT t.account_id IS NOT NULL, 'email_otp'::text, t.enabled_at,
    c.id IS NOT NULL, c.email
  FROM (SELECT v_self.account_id AS account_id) a
  LEFT JOIN public.account_two_step_settings t ON t.account_id = a.account_id
  LEFT JOIN public.native_access_credentials c
    ON c.account_id = a.account_id AND c.disabled_at IS NULL;
END $$;

-- Turns two-step verification on or off. Needs a recent confirmation and,
-- to turn it on, a password: the second step guards password sign-in.
-- Returns 'enabled', 'disabled', 'unchanged' or 'no_password'.
CREATE FUNCTION becomuna_auth.set_my_two_step_verification(
  p_session uuid, p_digest text, p_enabled boolean
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record; v_current boolean;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'two-step setting is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.accounts a WHERE a.id = v_self.account_id FOR UPDATE;
  v_current := EXISTS (SELECT 1 FROM public.account_two_step_settings t WHERE t.account_id = v_self.account_id);
  IF v_current = p_enabled THEN
    RETURN 'unchanged';
  END IF;
  IF p_enabled THEN
    IF NOT EXISTS (SELECT 1 FROM public.native_access_credentials c
                   WHERE c.account_id = v_self.account_id AND c.disabled_at IS NULL) THEN
      RETURN 'no_password';
    END IF;
    INSERT INTO public.account_two_step_settings(account_id, method, enabled_at, enabled_session_id)
    VALUES (v_self.account_id, 'email_otp', clock_timestamp(), p_session);
  ELSE
    DELETE FROM public.account_two_step_settings WHERE account_id = v_self.account_id;
    UPDATE public.auth_challenges SET revoked_at = clock_timestamp()
      WHERE account_id = v_self.account_id AND purpose = 'step_up'
        AND consumed_at IS NULL AND revoked_at IS NULL;
  END IF;
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id,
    CASE WHEN p_enabled THEN 'account.two_step.enabled' ELSE 'account.two_step.disabled' END,
    jsonb_build_object('method', 'email_otp'));
  RETURN CASE WHEN p_enabled THEN 'enabled' ELSE 'disabled' END;
END $$;

-- Called during password sign-in, after the API verified the password
-- against p_verified_hash. Returns 'not_required' when the account has no
-- two-step verification, 'issued' when it recorded a code challenge for the
-- sign-in email (the API then sends the code), or 'invalid' when the
-- credential changed or is not usable.
CREATE FUNCTION becomuna_auth.issue_two_step_sign_in_challenge(
  p_email text, p_verified_hash text, p_id uuid, p_mac text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target record; v_account uuid;
BEGIN
  IF p_id IS NULL OR p_mac IS NULL OR p_mac !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'two-step challenge is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  SELECT n.account_id INTO v_account FROM public.native_access_credentials n
    WHERE n.email = p_email AND n.disabled_at IS NULL AND n.credential_hash = p_verified_hash
      AND (n.expires_at IS NULL OR n.expires_at > clock_timestamp())
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'invalid';
  END IF;
  -- Only an account that turned two-step on needs the second step. Accounts
  -- without a self email contact (such as platform operators) cannot turn it
  -- on, so they sign in with the password as before.
  IF NOT EXISTS (SELECT 1 FROM public.account_two_step_settings t WHERE t.account_id = v_account) THEN
    RETURN 'not_required';
  END IF;
  SELECT * INTO target FROM becomuna_auth.native_email_target(p_email);
  IF NOT FOUND OR target.account_id IS DISTINCT FROM v_account THEN
    -- Two-step is on but the code has nowhere to go: refuse, never fall back to the password alone.
    RETURN 'invalid';
  END IF;
  UPDATE public.auth_challenges SET revoked_at = clock_timestamp()
    WHERE account_id = target.account_id AND purpose = 'step_up'
      AND consumed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.auth_challenges(id, account_id, person_id, self_grant_id, grant_kind,
    contact_id, purpose, token_digest, expires_at, max_attempts)
  VALUES (p_id, target.account_id, target.person_id, target.grant_id, 'self',
    target.contact_id, 'step_up', p_mac, clock_timestamp() + interval '10 minutes', 5);
  RETURN 'issued';
END $$;

-- Redeems a two-step sign-in code. Returns the current credential hash, for
-- the API to open the session exactly as password sign-in does, or no row:
-- unknown, expired, used up, wrong (counted) or proven with a password that
-- has since changed.
CREATE FUNCTION becomuna_auth.consume_two_step_sign_in_challenge(
  p_email text, p_id uuid, p_mac text
) RETURNS TABLE(credential_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target record; challenge public.auth_challenges%ROWTYPE; checked_at timestamptz;
  v_credential public.native_access_credentials%ROWTYPE;
BEGIN
  SELECT * INTO target FROM becomuna_auth.native_email_target(p_email);
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO challenge FROM public.auth_challenges
    WHERE id = p_id AND account_id = target.account_id AND contact_id = target.contact_id
      AND self_grant_id = target.grant_id AND purpose = 'step_up'
      AND consumed_at IS NULL AND revoked_at IS NULL
    FOR UPDATE;
  checked_at := clock_timestamp();
  IF NOT FOUND OR challenge.expires_at <= checked_at
     OR challenge.failed_attempts >= challenge.max_attempts THEN
    RETURN;
  END IF;
  IF challenge.token_digest IS DISTINCT FROM p_mac THEN
    UPDATE public.auth_challenges SET failed_attempts = failed_attempts + 1 WHERE id = p_id;
    RETURN;
  END IF;
  SELECT * INTO v_credential FROM public.native_access_credentials n
    WHERE n.account_id = target.account_id AND n.email = p_email AND n.disabled_at IS NULL
      AND (n.expires_at IS NULL OR n.expires_at > checked_at)
    FOR UPDATE;
  IF NOT FOUND OR v_credential.updated_at > challenge.created_at THEN
    UPDATE public.auth_challenges SET revoked_at = checked_at WHERE id = p_id;
    RETURN;
  END IF;
  UPDATE public.auth_challenges SET consumed_at = checked_at WHERE id = p_id;
  credential_hash := v_credential.credential_hash;
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Preferences
-- ---------------------------------------------------------------------------

CREATE TABLE public.account_preferences (
  person_id uuid PRIMARY KEY REFERENCES public.persons(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  locale text NOT NULL DEFAULT 'en-US',
  time_zone text,
  date_format text NOT NULL DEFAULT 'locale',
  hour_cycle text NOT NULL DEFAULT 'locale',
  reduce_motion boolean NOT NULL DEFAULT false,
  larger_text boolean NOT NULL DEFAULT false,
  high_contrast boolean NOT NULL DEFAULT false,
  underline_links boolean NOT NULL DEFAULT false,
  theme text NOT NULL DEFAULT 'system',
  density text NOT NULL DEFAULT 'comfortable',
  sync_appearance boolean NOT NULL DEFAULT true,
  CONSTRAINT account_preferences_locale_check CHECK (locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$' AND length(locale) <= 35),
  CONSTRAINT account_preferences_time_zone_check CHECK (time_zone IS NULL OR (length(time_zone) BETWEEN 1 AND 64)),
  CONSTRAINT account_preferences_date_format_check CHECK (date_format IN ('locale', 'month-day-year', 'day-month-year', 'year-month-day')),
  CONSTRAINT account_preferences_hour_cycle_check CHECK (hour_cycle IN ('locale', '12', '24')),
  CONSTRAINT account_preferences_theme_check CHECK (theme IN ('system', 'light', 'dark')),
  CONSTRAINT account_preferences_density_check CHECK (density IN ('comfortable', 'compact')),
  CONSTRAINT account_preferences_updated_check CHECK (updated_at >= created_at)
);
REVOKE ALL ON public.account_preferences FROM PUBLIC, becomuna_app;

-- The stored preferences, or the defaults (stored = false) when none are.
CREATE FUNCTION becomuna_auth.my_account_preferences(p_session uuid, p_digest text)
RETURNS TABLE(
  locale text, time_zone text, date_format text, hour_cycle text,
  reduce_motion boolean, larger_text boolean, high_contrast boolean, underline_links boolean,
  theme text, density text, sync_appearance boolean, stored boolean, updated_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  RETURN QUERY
  SELECT coalesce(p.locale, 'en-US'), p.time_zone, coalesce(p.date_format, 'locale'),
    coalesce(p.hour_cycle, 'locale'), coalesce(p.reduce_motion, false),
    coalesce(p.larger_text, false), coalesce(p.high_contrast, false),
    coalesce(p.underline_links, false), coalesce(p.theme, 'system'),
    coalesce(p.density, 'comfortable'), coalesce(p.sync_appearance, true),
    p.person_id IS NOT NULL, p.updated_at
  FROM (SELECT v_self.person_id AS person_id) s
  LEFT JOIN public.account_preferences p ON p.person_id = s.person_id;
END $$;

-- Stores the complete set of preferences. The time zone must be one
-- PostgreSQL knows (IANA); NULL follows the device.
CREATE FUNCTION becomuna_auth.set_my_account_preferences(
  p_session uuid, p_digest text,
  p_locale text, p_time_zone text, p_date_format text, p_hour_cycle text,
  p_reduce_motion boolean, p_larger_text boolean, p_high_contrast boolean,
  p_underline_links boolean, p_theme text, p_density text, p_sync_appearance boolean
) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record; v_at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF p_locale IS NULL OR p_locale !~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$' OR length(p_locale) > 35
     OR (p_time_zone IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_time_zone))
     OR p_date_format IS NULL OR p_date_format NOT IN ('locale', 'month-day-year', 'day-month-year', 'year-month-day')
     OR p_hour_cycle IS NULL OR p_hour_cycle NOT IN ('locale', '12', '24')
     OR p_theme IS NULL OR p_theme NOT IN ('system', 'light', 'dark')
     OR p_density IS NULL OR p_density NOT IN ('comfortable', 'compact')
     OR p_reduce_motion IS NULL OR p_larger_text IS NULL OR p_high_contrast IS NULL
     OR p_underline_links IS NULL OR p_sync_appearance IS NULL THEN
    RAISE EXCEPTION 'preferences are not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  INSERT INTO public.account_preferences AS p(
    person_id, created_at, updated_at, locale, time_zone, date_format, hour_cycle,
    reduce_motion, larger_text, high_contrast, underline_links, theme, density, sync_appearance)
  VALUES (v_self.person_id, v_at, v_at, p_locale, p_time_zone, p_date_format, p_hour_cycle,
    p_reduce_motion, p_larger_text, p_high_contrast, p_underline_links, p_theme, p_density,
    p_sync_appearance)
  ON CONFLICT (person_id) DO UPDATE SET
    updated_at = greatest(v_at, p.created_at), locale = EXCLUDED.locale,
    time_zone = EXCLUDED.time_zone, date_format = EXCLUDED.date_format,
    hour_cycle = EXCLUDED.hour_cycle, reduce_motion = EXCLUDED.reduce_motion,
    larger_text = EXCLUDED.larger_text, high_contrast = EXCLUDED.high_contrast,
    underline_links = EXCLUDED.underline_links, theme = EXCLUDED.theme,
    density = EXCLUDED.density, sync_appearance = EXCLUDED.sync_appearance;
  RETURN v_at;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Personal data export
-- ---------------------------------------------------------------------------

-- Records that the calling person downloaded their own data. The export is
-- assembled by the API from the person's own existing reads.
CREATE FUNCTION becomuna_auth.record_my_data_export(p_session uuid, p_digest text)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id, 'account.data.exported', '{}'::jsonb);
  RETURN clock_timestamp();
END $$;

-- ---------------------------------------------------------------------------
-- 7. Account closure
-- ---------------------------------------------------------------------------

CREATE TABLE public.account_closure_requests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  account_id uuid NOT NULL REFERENCES public.accounts(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  requested_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
  scheduled_for timestamptz NOT NULL,
  cancelled_at timestamptz,
  cancelled_session_id uuid REFERENCES public.auth_sessions(id),
  CONSTRAINT account_closure_requests_schedule_check CHECK (scheduled_for > created_at),
  CONSTRAINT account_closure_requests_cancellation_check CHECK ((cancelled_at IS NULL) = (cancelled_session_id IS NULL))
);
CREATE UNIQUE INDEX account_closure_requests_pending ON public.account_closure_requests(account_id)
  WHERE cancelled_at IS NULL;
REVOKE ALL ON public.account_closure_requests FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.my_account_closure(p_session uuid, p_digest text)
RETURNS TABLE(id uuid, requested_at timestamptz, scheduled_for timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  RETURN QUERY SELECT r.id, r.created_at, r.scheduled_for
    FROM public.account_closure_requests r
    WHERE r.account_id = v_self.account_id AND r.cancelled_at IS NULL;
END $$;

-- Requests closure of the calling account, scheduled 30 days out. Needs a
-- recent confirmation. A pending request is returned unchanged.
CREATE FUNCTION becomuna_auth.request_my_account_closure(
  p_session uuid, p_digest text, p_id uuid
) RETURNS TABLE(id uuid, requested_at timestamptz, scheduled_for timestamptz, created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record; v_at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'closure is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  IF NOT becomuna_auth.session_recently_confirmed(p_session) THEN
    RAISE EXCEPTION 'recent confirmation required' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.accounts a WHERE a.id = v_self.account_id FOR UPDATE;
  RETURN QUERY SELECT r.id, r.created_at, r.scheduled_for, false
    FROM public.account_closure_requests r
    WHERE r.account_id = v_self.account_id AND r.cancelled_at IS NULL;
  IF FOUND THEN
    RETURN;
  END IF;
  INSERT INTO public.account_closure_requests(id, created_at, account_id, person_id,
    requested_session_id, scheduled_for)
  VALUES (p_id, v_at, v_self.account_id, v_self.person_id, p_session, v_at + interval '30 days');
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id, 'account.closure.requested',
    jsonb_build_object('closureRequestId', p_id));
  id := p_id;
  requested_at := v_at;
  scheduled_for := v_at + interval '30 days';
  created := true;
  RETURN NEXT;
END $$;

-- Cancels the pending closure during its grace period. Returns whether one
-- was cancelled.
CREATE FUNCTION becomuna_auth.cancel_my_account_closure(p_session uuid, p_digest text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record; v_id uuid;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  UPDATE public.account_closure_requests r
    SET cancelled_at = clock_timestamp(), cancelled_session_id = p_session
    WHERE r.account_id = v_self.account_id AND r.cancelled_at IS NULL
      AND r.scheduled_for > clock_timestamp()
    RETURNING r.id INTO v_id;
  IF v_id IS NULL THEN
    RETURN false;
  END IF;
  PERFORM becomuna_auth.record_account_self_service_event(
    p_session, v_self.person_id, v_self.context_id, 'account.closure.cancelled',
    jsonb_build_object('closureRequestId', v_id));
  RETURN true;
END $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  becomuna_auth.my_personal_information(uuid,text),
  becomuna_auth.set_my_personal_information(uuid,text,text,text,text,text),
  becomuna_auth.request_my_email_change(uuid,text,uuid,text,text),
  becomuna_auth.confirm_my_email_change(uuid,text,uuid,text),
  becomuna_auth.my_password_credential(uuid,text),
  becomuna_auth.change_my_password(uuid,text,text,text,boolean,uuid,uuid),
  becomuna_auth.my_two_step_verification(uuid,text),
  becomuna_auth.set_my_two_step_verification(uuid,text,boolean),
  becomuna_auth.issue_two_step_sign_in_challenge(text,text,uuid,text),
  becomuna_auth.consume_two_step_sign_in_challenge(text,uuid,text),
  becomuna_auth.my_account_preferences(uuid,text),
  becomuna_auth.set_my_account_preferences(uuid,text,text,text,text,text,boolean,boolean,boolean,boolean,text,text,boolean),
  becomuna_auth.record_my_data_export(uuid,text),
  becomuna_auth.my_account_closure(uuid,text),
  becomuna_auth.request_my_account_closure(uuid,text,uuid),
  becomuna_auth.cancel_my_account_closure(uuid,text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.my_personal_information(uuid,text),
  becomuna_auth.set_my_personal_information(uuid,text,text,text,text,text),
  becomuna_auth.request_my_email_change(uuid,text,uuid,text,text),
  becomuna_auth.confirm_my_email_change(uuid,text,uuid,text),
  becomuna_auth.my_password_credential(uuid,text),
  becomuna_auth.change_my_password(uuid,text,text,text,boolean,uuid,uuid),
  becomuna_auth.my_two_step_verification(uuid,text),
  becomuna_auth.set_my_two_step_verification(uuid,text,boolean),
  becomuna_auth.issue_two_step_sign_in_challenge(text,text,uuid,text),
  becomuna_auth.consume_two_step_sign_in_challenge(text,uuid,text),
  becomuna_auth.my_account_preferences(uuid,text),
  becomuna_auth.set_my_account_preferences(uuid,text,text,text,text,text,boolean,boolean,boolean,boolean,text,text,boolean),
  becomuna_auth.record_my_data_export(uuid,text),
  becomuna_auth.my_account_closure(uuid,text),
  becomuna_auth.request_my_account_closure(uuid,text,uuid),
  becomuna_auth.cancel_my_account_closure(uuid,text)
TO becomuna_app;
