-- Test-only snapshot of the held native-access candidate (8d3982fd).
-- Never add this fixture to the canonical migration manifest.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'becomuna_test_ws01' THEN
    RAISE EXCEPTION 'native access candidate requires disposable WS01 test database';
  END IF;
END
$guard$;

CREATE TABLE IF NOT EXISTS public.native_access_credentials (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid NOT NULL UNIQUE REFERENCES public.accounts(id),
  email text NOT NULL UNIQUE,
  credential_hash text NOT NULL,
  algorithm text NOT NULL DEFAULT 'scrypt',
  expires_at timestamptz,
  disabled_at timestamptz,
  CONSTRAINT native_access_credentials_email CHECK (email = lower(btrim(email)) AND email <> ''),
  CONSTRAINT native_access_credentials_algorithm CHECK (algorithm = 'scrypt')
);
CREATE TABLE IF NOT EXISTS public.native_access_invitations (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid NOT NULL REFERENCES public.accounts(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  email text NOT NULL,
  token_digest text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_by_person_id uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT native_access_invitations_email CHECK (email = lower(btrim(email)) AND email <> ''),
  CONSTRAINT native_access_invitations_outcome CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
CREATE TABLE IF NOT EXISTS public.native_login_attempts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  scope_digest text NOT NULL,
  CONSTRAINT native_login_attempts_expiry CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS ix_native_access_credentials_email ON public.native_access_credentials(email);
CREATE INDEX IF NOT EXISTS ix_native_access_credentials_account_id ON public.native_access_credentials(account_id);
CREATE INDEX IF NOT EXISTS ix_native_access_invitations_email ON public.native_access_invitations(email);
CREATE INDEX IF NOT EXISTS ix_native_access_invitations_account_id ON public.native_access_invitations(account_id);
CREATE INDEX IF NOT EXISTS ix_native_access_invitations_expires_at ON public.native_access_invitations(expires_at);
CREATE INDEX IF NOT EXISTS ix_native_login_attempts_scope_digest ON public.native_login_attempts(scope_digest);
CREATE INDEX IF NOT EXISTS ix_native_login_attempts_expires_at ON public.native_login_attempts(expires_at);

CREATE OR REPLACE FUNCTION becomuna_auth.claim_native_login_attempt(
  p_attempt uuid,
  p_scope text,
  p_limit integer,
  p_window integer
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  recent_count integer;
BEGIN
  IF p_attempt IS NULL OR p_scope IS NULL OR length(p_scope) <> 64
     OR p_limit < 1 OR p_limit > 100 OR p_window < 1 OR p_window > 3600 THEN
    RAISE EXCEPTION 'authentication request invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_scope, 0));
  DELETE FROM native_login_attempts WHERE expires_at <= clock_timestamp();
  SELECT count(*)::integer INTO recent_count
    FROM native_login_attempts
   WHERE scope_digest = p_scope AND expires_at > clock_timestamp();
  IF recent_count >= p_limit THEN
    RETURN false;
  END IF;
  INSERT INTO native_login_attempts(id, expires_at, scope_digest)
  VALUES (p_attempt, clock_timestamp() + make_interval(secs => p_window), p_scope);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.release_native_login_attempt(p_attempt uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  DELETE FROM native_login_attempts WHERE id = p_attempt;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.open_native_session(
  p_issuer text,
  p_subject text,
  p_token_digest text,
  p_expires_at timestamptz,
  p_session uuid,
  p_context uuid
) RETURNS TABLE (
  session_id uuid,
  account_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  grant_id uuid,
  expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  RETURN QUERY
  SELECT * FROM becomuna_auth.open_oidc_session(
    p_issuer, p_subject, p_token_digest, p_expires_at, p_session, p_context
  );
  UPDATE auth_sessions
     SET authentication_method = 'password'
   WHERE id = p_session;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.find_native_access_credential(p_email text)
RETURNS TABLE (
  account_id uuid,
  credential_hash text,
  expires_at timestamptz,
  disabled_at timestamptz,
  account_status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  normalized text;
BEGIN
  normalized := lower(btrim(p_email));
  IF normalized = '' OR length(normalized) > 320 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT c.account_id, c.credential_hash, c.expires_at, c.disabled_at, a.status
    FROM native_access_credentials c
    JOIN accounts a ON a.id = c.account_id
   WHERE c.email = normalized;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.issue_native_access_invitation(
  p_session uuid,
  p_digest text,
  p_invitation uuid,
  p_organization uuid,
  p_person uuid,
  p_email text,
  p_token_digest text,
  p_expires_at timestamptz
) RETURNS TABLE (
  invitation_id uuid,
  account_id uuid,
  person_id uuid,
  email text,
  expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  target_account accounts%ROWTYPE;
  existing native_access_invitations%ROWTYPE;
  normalized text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  normalized := lower(btrim(p_email));
  IF p_invitation IS NULL OR p_organization IS NULL OR p_person IS NULL
     OR normalized = '' OR length(normalized) > 320
     OR p_token_digest IS NULL OR length(p_token_digest) <> 64
     OR p_expires_at <= clock_timestamp() OR p_expires_at > clock_timestamp() + interval '30 days' THEN
    RAISE EXCEPTION 'invitation is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT a.* INTO target_account
    FROM accounts a
    JOIN account_person_grants g ON g.account_id = a.id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
   ORDER BY g.valid_from DESC
   LIMIT 1
   FOR UPDATE OF a;
  IF target_account.id IS NULL THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM person_contacts c
    WHERE c.person_id = p_person AND c.kind = 'email' AND lower(btrim(c.value)) = normalized
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM native_access_invitations WHERE id = p_invitation FOR UPDATE;
  IF FOUND THEN
    IF existing.account_id IS DISTINCT FROM target_account.id
       OR existing.organization_id IS DISTINCT FROM p_organization
       OR existing.person_id IS DISTINCT FROM p_person
       OR existing.email IS DISTINCT FROM normalized
       OR existing.token_digest IS DISTINCT FROM p_token_digest
       OR existing.expires_at IS DISTINCT FROM p_expires_at
       OR existing.accepted_at IS NOT NULL OR existing.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'invitation conflict' USING ERRCODE='unique_violation';
    END IF;
    invitation_id := existing.id;
    account_id := existing.account_id;
    person_id := existing.person_id;
    email := existing.email;
    expires_at := existing.expires_at;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM native_access_credentials WHERE native_access_credentials.account_id = target_account.id) THEN
    RAISE EXCEPTION 'account already has native access' USING ERRCODE='check_violation';
  END IF;
  UPDATE native_access_invitations SET revoked_at = clock_timestamp()
   WHERE native_access_invitations.account_id = target_account.id
     AND accepted_at IS NULL AND revoked_at IS NULL;
  INSERT INTO native_access_invitations(
    id, account_id, person_id, organization_id, email, token_digest,
    expires_at, created_by_person_id
  ) VALUES (
    p_invitation, target_account.id, p_person, p_organization, normalized,
    p_token_digest, p_expires_at, actor_id
  );
  invitation_id := p_invitation;
  account_id := target_account.id;
  person_id := p_person;
  email := normalized;
  expires_at := p_expires_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_native_access_invitation(
  p_email text,
  p_token_digest text,
  p_credential uuid,
  p_identity uuid,
  p_credential_hash text
) RETURNS TABLE (
  account_id uuid,
  person_id uuid,
  issuer text,
  subject text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  invitation_row native_access_invitations%ROWTYPE;
  account_row accounts%ROWTYPE;
  normalized text;
BEGIN
  normalized := lower(btrim(p_email));
  IF normalized = '' OR length(normalized) > 320
     OR p_token_digest IS NULL OR length(p_token_digest) <> 64
     OR p_credential IS NULL OR p_identity IS NULL
     OR p_credential_hash IS NULL OR length(p_credential_hash) > 512 THEN
    RAISE EXCEPTION 'invitation is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT i.* INTO invitation_row
    FROM native_access_invitations i
   WHERE i.email = normalized AND i.token_digest = p_token_digest
     AND i.accepted_at IS NULL AND i.revoked_at IS NULL
   FOR UPDATE;
  IF NOT FOUND OR invitation_row.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'invitation is not valid' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO account_row FROM accounts WHERE id = invitation_row.account_id FOR UPDATE;
  IF account_row.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'invitation is not valid' USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM native_access_credentials c WHERE c.email = normalized OR c.account_id = account_row.id) THEN
    RAISE EXCEPTION 'invitation conflict' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO native_access_credentials(
    id, account_id, email, credential_hash, expires_at
  ) VALUES (
    p_credential, account_row.id, normalized, p_credential_hash, clock_timestamp() + interval '365 days'
  );
  INSERT INTO auth_identities(id, account_id, issuer, subject)
  VALUES (p_identity, account_row.id, 'urn:becomuna:native', normalized);
  UPDATE native_access_invitations SET accepted_at = clock_timestamp() WHERE id = invitation_row.id;
  UPDATE accounts SET status = 'active' WHERE id = account_row.id;
  UPDATE person_contacts SET verified_at = clock_timestamp()
   WHERE person_contacts.person_id = invitation_row.person_id
     AND person_contacts.kind = 'email'
     AND lower(btrim(person_contacts.value)) = normalized
     AND person_contacts.verified_at IS NULL;
  account_id := account_row.id;
  person_id := invitation_row.person_id;
  issuer := 'urn:becomuna:native';
  subject := normalized;
  RETURN NEXT;
END $$;

REVOKE ALL ON TABLE public.native_access_credentials, public.native_access_invitations, public.native_login_attempts FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.claim_native_login_attempt(uuid, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.release_native_login_attempt(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.open_native_session(text, text, text, timestamptz, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.find_native_access_credential(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.issue_native_access_invitation(uuid, text, uuid, uuid, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_native_access_invitation(text, text, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_native_login_attempt(uuid, text, integer, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.release_native_login_attempt(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_native_session(text, text, text, timestamptz, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.find_native_access_credential(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_native_access_invitation(uuid, text, uuid, uuid, uuid, text, text, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_native_access_invitation(text, text, uuid, uuid, text) TO becomuna_app;

INSERT INTO auth_identities (id, account_id, issuer, subject) VALUES
  ('f1000000-0000-4000-8000-0000000001c0', 'f1000000-0000-4000-8000-0000000000a0', 'urn:becomuna:native', 'learner-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c1', 'f1000000-0000-4000-8000-0000000000a1', 'urn:becomuna:native', 'teacher-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c2', 'f1000000-0000-4000-8000-0000000000a2', 'urn:becomuna:native', 'guardian-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c3', 'f1000000-0000-4000-8000-0000000000a3', 'urn:becomuna:native', 'learner-b@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c4', 'f1000000-0000-4000-8000-0000000000a4', 'urn:becomuna:native', 'teacher-b@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c5', 'f1000000-0000-4000-8000-0000000000a5', 'urn:becomuna:native', 'finance-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c6', 'f1000000-0000-4000-8000-0000000000a6', 'urn:becomuna:native', 'staff-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c7', 'f1000000-0000-4000-8000-0000000000a7', 'urn:becomuna:native', 'outsider@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c8', 'f1000000-0000-4000-8000-0000000000a8', 'urn:becomuna:native', 'disabled-user@example.invalid');

INSERT INTO native_access_credentials (id, account_id, email, credential_hash, expires_at) VALUES
  ('f1000000-0000-4000-8000-0000000001d0', 'f1000000-0000-4000-8000-0000000000a0', 'learner-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d1', 'f1000000-0000-4000-8000-0000000000a1', 'teacher-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d2', 'f1000000-0000-4000-8000-0000000000a2', 'guardian-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d3', 'f1000000-0000-4000-8000-0000000000a3', 'learner-b@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d4', 'f1000000-0000-4000-8000-0000000000a4', 'teacher-b@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d5', 'f1000000-0000-4000-8000-0000000000a5', 'finance-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d6', 'f1000000-0000-4000-8000-0000000000a6', 'staff-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d7', 'f1000000-0000-4000-8000-0000000000a7', 'outsider@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d8', 'f1000000-0000-4000-8000-0000000000a8', 'disabled-user@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years');

COMMIT;
