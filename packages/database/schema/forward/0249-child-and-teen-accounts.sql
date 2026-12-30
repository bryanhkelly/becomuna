-- Child and teen accounts: a birth date at sign-up, a parent's decision, and a
-- parent's approval of each program a teen joins on their own.
ALTER TABLE public.account_signups ADD COLUMN birth_date date, ADD COLUMN guardian_email text,
  ADD CONSTRAINT account_signups_guardian_email_check CHECK (guardian_email IS NULL OR (
    birth_date IS NOT NULL AND guardian_email = lower(btrim(guardian_email))
    AND guardian_email <> email AND length(guardian_email) BETWEEN 3 AND 254));

CREATE TABLE public.guardian_requests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  guardian_email text NOT NULL CHECK (guardian_email = lower(btrim(guardian_email)) AND length(guardian_email) BETWEEN 3 AND 254),
  given_name text NOT NULL CHECK (given_name = btrim(given_name) AND length(given_name) BETWEEN 1 AND 80),
  birth_date date NOT NULL,
  dependent_id uuid REFERENCES public.persons(id),
  expires_at timestamptz NOT NULL,
  decision text CHECK (decision IN ('approved', 'declined')),
  decided_at timestamptz,
  decided_by uuid REFERENCES public.persons(id),
  CONSTRAINT guardian_requests_decided_check CHECK (
    (decision IS NULL) = (decided_at IS NULL) AND (decision IS NULL) = (decided_by IS NULL))
);
CREATE INDEX guardian_requests_guardian_email ON public.guardian_requests (guardian_email);
CREATE INDEX guardian_requests_dependent_id ON public.guardian_requests (dependent_id);
CREATE INDEX guardian_requests_decided_by ON public.guardian_requests (decided_by);
REVOKE ALL ON public.guardian_requests FROM PUBLIC, becomuna_app;

CREATE TABLE public.program_approvals (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  decision text CHECK (decision IN ('approved', 'declined')),
  decided_at timestamptz,
  decided_by uuid REFERENCES public.persons(id),
  UNIQUE (person_id, deployment_id),
  CONSTRAINT program_approvals_decided_check CHECK (
    (decision IS NULL) = (decided_at IS NULL) AND (decision IS NULL) = (decided_by IS NULL)
    AND decided_by IS DISTINCT FROM person_id)
);
CREATE INDEX program_approvals_deployment_id ON public.program_approvals (deployment_id);
CREATE INDEX program_approvals_decided_by ON public.program_approvals (decided_by);
REVOKE ALL ON public.program_approvals FROM PUBLIC, becomuna_app;

-- Someone who gave a birth date under 18 themself, or whose parent did.
CREATE FUNCTION becomuna_auth.declared_minor(p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT birth_date FROM declared_birth_dates WHERE person_id = p_person
                   UNION ALL SELECT birth_date FROM guardian_declarations WHERE dependent_id = p_person) b
     WHERE b.birth_date > (CURRENT_DATE - interval '18 years')::date)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.declared_minor(uuid) FROM PUBLIC;

-- Every way into a program ends in one of these tables. A minor acting for
-- themself needs a parent's approval of that program; a parent or staff member
-- acting for them does not.
CREATE FUNCTION becomuna_auth.require_program_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF TG_TABLE_NAME = 'applications' AND NEW.state <> 'submitted' THEN RETURN NEW; END IF;
  IF COALESCE(becomuna_auth.actor(), NEW.person_id) = NEW.person_id
     AND becomuna_auth.declared_minor(NEW.person_id)
     AND NOT EXISTS (SELECT 1 FROM program_approvals a
       WHERE a.person_id = NEW.person_id AND a.deployment_id = NEW.deployment_id AND a.decision = 'approved') THEN
    RAISE EXCEPTION 'a parent must approve this program first' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_program_approval() FROM PUBLIC;
CREATE TRIGGER applications_program_approval BEFORE INSERT OR UPDATE OF state ON public.applications
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.require_program_approval();
CREATE TRIGGER enrollments_program_approval BEFORE INSERT ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.require_program_approval();
CREATE TRIGGER class_enrollments_program_approval BEFORE INSERT ON public.class_enrollments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.require_program_approval();

-- A minor cannot give a second, adult birth date.
CREATE FUNCTION becomuna_auth.keep_minor_birth_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF becomuna_auth.declared_minor(NEW.person_id) THEN
    RAISE EXCEPTION 'a different birth date is already on record' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.keep_minor_birth_date() FROM PUBLIC;
CREATE TRIGGER declared_birth_dates_keep_minor BEFORE INSERT OR UPDATE OF birth_date ON public.declared_birth_dates
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.keep_minor_birth_date();

-- Sign-up with a birth date. A teenager also names a parent or guardian;
-- someone under 13 cannot sign up and asks a parent instead.
CREATE FUNCTION becomuna_auth.request_account_signup(p_id uuid, p_email text, p_given_name text, p_family_name text, p_purpose text, p_token_digest text, p_birth_date date, p_guardian_email text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  guardian text := NULLIF(lower(btrim(p_guardian_email)), '');
  teen boolean := p_birth_date > (CURRENT_DATE - interval '18 years')::date;
BEGIN
  IF p_birth_date IS NULL OR p_birth_date <= DATE '1900-01-01'
     OR p_birth_date > (CURRENT_DATE - interval '13 years')::date
     OR teen IS DISTINCT FROM (guardian IS NOT NULL)
     OR (teen AND (p_purpose IS DISTINCT FROM 'personal' OR guardian !~ '^[^[:space:]@]+@[^[:space:]@]+$'
                   OR length(guardian) > 254 OR guardian = lower(btrim(p_email)))) THEN
    RAISE EXCEPTION 'sign-up is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT becomuna_auth.request_account_signup(p_id, p_email, p_given_name, p_family_name, p_purpose, p_token_digest) THEN
    RETURN false;
  END IF;
  UPDATE account_signups SET birth_date = p_birth_date, guardian_email = guardian WHERE id = p_id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.request_account_signup(uuid, text, text, text, text, text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_account_signup(uuid, text, text, text, text, text, date, text) TO becomuna_app;

-- When a sign-up with a birth date completes, the person keeps that date and a
-- teenager's parent gets a request.
CREATE FUNCTION becomuna_auth.record_signup_birth_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  INSERT INTO declared_birth_dates (person_id, birth_date) VALUES (NEW.person_id, NEW.birth_date);
  IF NEW.guardian_email IS NOT NULL THEN
    INSERT INTO guardian_requests (id, guardian_email, given_name, birth_date, dependent_id, expires_at)
    VALUES (NEW.id, NEW.guardian_email, NEW.given_name, NEW.birth_date, NEW.person_id, clock_timestamp() + interval '1 year');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_signup_birth_date() FROM PUBLIC;
CREATE TRIGGER account_signups_birth_date AFTER UPDATE OF consumed_at ON public.account_signups
  FOR EACH ROW WHEN (OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL AND NEW.birth_date IS NOT NULL)
  EXECUTE FUNCTION becomuna_auth.record_signup_birth_date();

-- Who to tell about a completed teenager's sign-up, for the caller that made it.
CREATE FUNCTION becomuna_auth.signup_guardian_request(p_signup uuid, p_account uuid)
RETURNS TABLE(guardian_email text, given_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT s.guardian_email, s.given_name FROM account_signups s
   WHERE s.id = p_signup AND s.account_id = p_account AND s.guardian_email IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.signup_guardian_request(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.signup_guardian_request(uuid, uuid) TO becomuna_app;

-- A child under 13 asks a parent. Only a first name, a birth date and the
-- parent's email are kept, and they go when the parent declines or two weeks pass.
CREATE FUNCTION becomuna_auth.request_child_account(p_id uuid, p_given_name text, p_birth_date date, p_guardian_email text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  given text := btrim(p_given_name);
  guardian text := lower(btrim(p_guardian_email));
BEGIN
  IF p_id IS NULL OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR guardian IS NULL OR guardian !~ '^[^[:space:]@]+@[^[:space:]@]+$' OR length(guardian) > 254
     OR p_birth_date IS NULL OR p_birth_date > CURRENT_DATE
     OR p_birth_date <= (CURRENT_DATE - interval '13 years')::date THEN
    RAISE EXCEPTION 'child request is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('guardian-request:' || guardian, 0));
  DELETE FROM guardian_requests WHERE dependent_id IS NULL AND expires_at <= clock_timestamp();
  IF (SELECT count(*) FROM guardian_requests r WHERE r.guardian_email = guardian AND r.decision IS NULL) >= 5
     OR EXISTS (SELECT 1 FROM guardian_requests r WHERE r.guardian_email = guardian AND r.decision IS NULL
                 AND lower(r.given_name) = lower(given) AND r.birth_date = p_birth_date) THEN
    RETURN false;
  END IF;
  INSERT INTO guardian_requests (id, guardian_email, given_name, birth_date, expires_at)
  VALUES (p_id, guardian, given, p_birth_date, clock_timestamp() + interval '14 days');
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.request_child_account(uuid, text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_child_account(uuid, text, date, text) TO becomuna_app;

-- Requests sent to an email address the reader has confirmed.
CREATE FUNCTION becomuna_auth.my_guardian_requests()
RETURNS TABLE(request_id uuid, given_name text, family_name text, birth_date date, has_account boolean, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT r.id, r.given_name, p.family_name, r.birth_date, r.dependent_id IS NOT NULL, r.created_at
    FROM guardian_requests r LEFT JOIN persons p ON p.id = r.dependent_id
   WHERE r.decision IS NULL AND r.expires_at > now()
     AND r.dependent_id IS DISTINCT FROM becomuna_auth.actor()
     AND EXISTS (SELECT 1 FROM person_contacts c WHERE c.person_id = becomuna_auth.actor()
                  AND c.kind = 'email' AND c.verified_at IS NOT NULL AND lower(c.value) = r.guardian_email)
   ORDER BY r.created_at, r.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_guardian_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_guardian_requests() TO becomuna_app;

CREATE FUNCTION becomuna_auth.decide_guardian_request(p_session uuid, p_digest text, p_request uuid, p_approve boolean, p_person uuid, p_authority uuid, p_family_name text, p_relationship text)
RETURNS TABLE(person_id uuid, decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  asked guardian_requests%ROWTYPE;
  child uuid;
BEGIN
  SELECT * INTO asked FROM guardian_requests r WHERE r.id = p_request FOR UPDATE;
  IF NOT FOUND OR asked.dependent_id IS NOT DISTINCT FROM actor_id OR becomuna_auth.declared_minor(actor_id)
     OR NOT EXISTS (SELECT 1 FROM person_contacts c WHERE c.person_id = actor_id
          AND c.kind = 'email' AND c.verified_at IS NOT NULL AND lower(c.value) = asked.guardian_email) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF asked.decision IS NOT NULL THEN
    IF asked.decided_by <> actor_id OR (asked.decision = 'approved') IS DISTINCT FROM p_approve THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT asked.dependent_id, asked.decision;
    RETURN;
  END IF;
  IF asked.expires_at <= now() OR p_approve IS NULL THEN
    RAISE EXCEPTION 'guardian request has ended' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT p_approve THEN
    -- Nothing about a child without an account is kept.
    IF asked.dependent_id IS NULL THEN DELETE FROM guardian_requests WHERE id = asked.id;
    ELSE UPDATE guardian_requests SET decision = 'declined', decided_at = clock_timestamp(), decided_by = actor_id WHERE id = asked.id;
    END IF;
    RETURN QUERY SELECT asked.dependent_id, 'declined'::text;
    RETURN;
  END IF;
  IF asked.dependent_id IS NULL THEN
    -- A child this parent already added is the same child.
    SELECT d.dependent_id INTO child FROM guardian_declarations d
      JOIN persons p ON p.id = d.dependent_id
      JOIN guardian_authorities a ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id) AND a.revoked_at IS NULL
     WHERE d.guardian_id = actor_id AND d.birth_date = asked.birth_date
       AND lower(p.given_name) = lower(asked.given_name) AND lower(p.family_name) = lower(btrim(p_family_name));
    IF child IS NULL THEN
      SELECT c.person_id INTO child FROM becomuna_auth.declare_child(p_session, p_digest, asked.id, p_person, p_authority,
        asked.given_name, p_family_name, asked.birth_date, p_relationship) c;
    END IF;
  ELSE
    child := asked.dependent_id;
    IF p_authority IS NULL OR p_relationship IS NULL
       OR EXISTS (SELECT 1 FROM guardian_declarations d WHERE d.dependent_id = child) THEN
      RAISE EXCEPTION 'child details are not valid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from)
    VALUES (p_authority, actor_id, child, '{"enrollment":true}'::jsonb, actor_id, now());
    INSERT INTO guardian_declarations (id, guardian_id, dependent_id, authority_id, relationship, birth_date)
    VALUES (asked.id, actor_id, child, p_authority, p_relationship, asked.birth_date);
  END IF;
  UPDATE guardian_requests SET decision = 'approved', decided_at = clock_timestamp(), decided_by = actor_id, dependent_id = child
   WHERE id = asked.id;
  RETURN QUERY SELECT child, 'approved'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.decide_guardian_request(uuid, text, uuid, boolean, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_guardian_request(uuid, text, uuid, boolean, uuid, uuid, text, text) TO becomuna_app;

-- The parent who added a child, and whose access has not ended.
CREATE FUNCTION becomuna_auth.actor_added_child(p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT becomuna_auth.declared_minor(p_person) AND EXISTS (
    SELECT 1 FROM guardian_declarations d
      JOIN guardian_authorities a ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id) AND a.revoked_at IS NULL
     WHERE d.dependent_id = p_person AND d.guardian_id = becomuna_auth.actor())
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_added_child(uuid) FROM PUBLIC;

-- The children the reader added and whether each can sign in. A username has no
-- @; a teenager who signed up keeps their own email and password.
CREATE FUNCTION becomuna_auth.my_child_sign_ins()
RETURNS TABLE(person_id uuid, given_name text, family_name text, username text, manages_own boolean, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT p.id, p.given_name, p.family_name, CASE WHEN position('@' IN c.email) = 0 THEN c.email END,
         COALESCE(position('@' IN c.email) > 0, false), c.id IS NOT NULL AND c.disabled_at IS NULL
    FROM guardian_declarations d JOIN persons p ON p.id = d.dependent_id
    LEFT JOIN account_person_grants g ON g.person_id = p.id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
    LEFT JOIN native_access_credentials c ON c.account_id = g.account_id
   WHERE d.guardian_id = becomuna_auth.actor() AND becomuna_auth.actor_added_child(p.id)
   ORDER BY p.given_name, p.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_child_sign_ins() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_child_sign_ins() TO becomuna_app;

-- Sets up a child's sign-in, or replaces its password. Either ends the child's
-- open sessions.
CREATE FUNCTION becomuna_auth.set_child_sign_in(p_session uuid, p_digest text, p_person uuid, p_username text, p_credential_hash text, p_account uuid, p_grant uuid, p_credential uuid, p_identity uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  chosen text := lower(btrim(p_username));
  existing native_access_credentials%ROWTYPE;
BEGIN
  IF actor_id IS NULL OR NOT becomuna_auth.actor_added_child(p_person) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF chosen IS NULL OR chosen !~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'
     OR p_credential_hash IS NULL OR length(p_credential_hash) > 512 THEN
    RAISE EXCEPTION 'username is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM persons WHERE id = p_person FOR UPDATE;
  SELECT c.* INTO existing FROM native_access_credentials c
    JOIN account_person_grants g ON g.account_id = c.account_id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL FOR UPDATE OF c;
  IF FOUND THEN
    IF existing.email <> chosen THEN
      RAISE EXCEPTION 'this child already has a sign-in' USING ERRCODE = 'unique_violation';
    END IF;
    UPDATE native_access_credentials SET credential_hash = p_credential_hash, disabled_at = NULL,
           updated_at = clock_timestamp(), expires_at = clock_timestamp() + interval '365 days' WHERE id = existing.id;
    UPDATE auth_sessions SET revoked_at = clock_timestamp() WHERE account_id = existing.account_id AND revoked_at IS NULL;
    RETURN chosen;
  END IF;
  IF EXISTS (SELECT 1 FROM account_person_grants g WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'this child already has a sign-in' USING ERRCODE = 'unique_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-signup:' || chosen, 0));
  IF EXISTS (SELECT 1 FROM native_access_credentials c WHERE c.email = chosen) THEN
    RAISE EXCEPTION 'username is taken' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO accounts (id, status) VALUES (p_account, 'active');
  INSERT INTO account_person_grants (id, account_id, person_id, grant_kind, purpose, valid_from)
  VALUES (p_grant, p_account, p_person, 'self', NULL, clock_timestamp());
  INSERT INTO native_access_credentials (id, account_id, email, credential_hash, expires_at)
  VALUES (p_credential, p_account, chosen, p_credential_hash, clock_timestamp() + interval '365 days');
  INSERT INTO auth_identities (id, account_id, issuer, subject) VALUES (p_identity, p_account, 'urn:becomuna:native', chosen);
  RETURN chosen;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_child_sign_in(uuid, text, uuid, text, text, uuid, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_child_sign_in(uuid, text, uuid, text, text, uuid, uuid, uuid, uuid) TO becomuna_app;

-- A parent turns a child's sign-in off, which signs the child out everywhere.
CREATE FUNCTION becomuna_auth.close_child_sign_in(p_session uuid, p_digest text, p_person uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  target uuid;
BEGIN
  SELECT c.account_id INTO target FROM native_access_credentials c
    JOIN account_person_grants g ON g.account_id = c.account_id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL AND position('@' IN c.email) = 0;
  IF actor_id IS NULL OR target IS NULL OR NOT becomuna_auth.actor_added_child(p_person) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE native_access_credentials SET disabled_at = clock_timestamp(), updated_at = clock_timestamp()
   WHERE account_id = target AND disabled_at IS NULL;
  UPDATE auth_sessions SET revoked_at = clock_timestamp() WHERE account_id = target AND revoked_at IS NULL;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.close_child_sign_in(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.close_child_sign_in(uuid, text, uuid) TO becomuna_app;

-- A minor asks a parent about a program. Asking again after a refusal reopens it.
CREATE FUNCTION becomuna_auth.request_program_approval(p_session uuid, p_digest text, p_id uuid, p_deployment uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  result text;
BEGIN
  IF p_id IS NULL OR NOT becomuna_auth.declared_minor(actor_id)
     OR NOT EXISTS (SELECT 1 FROM deployments d WHERE d.id = p_deployment AND d.state = 'active') THEN
    RAISE EXCEPTION 'program approval is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO program_approvals AS a (id, person_id, deployment_id) VALUES (p_id, actor_id, p_deployment)
  ON CONFLICT (person_id, deployment_id) DO UPDATE
     SET decision = NULL, decided_at = NULL, decided_by = NULL, created_at = clock_timestamp()
   WHERE a.decision = 'declined';
  SELECT COALESCE(a.decision, 'waiting') INTO result FROM program_approvals a
   WHERE a.person_id = actor_id AND a.deployment_id = p_deployment;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.request_program_approval(uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_program_approval(uuid, text, uuid, uuid) TO becomuna_app;

-- The reader's own requests, and those of the children they decide for.
CREATE FUNCTION becomuna_auth.my_program_approvals()
RETURNS TABLE(approval_id uuid, person_id uuid, given_name text, family_name text, deployment_id uuid, program_name text, organization_name text, state text, own boolean, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT a.id, p.id, p.given_name, p.family_name, a.deployment_id, d.name, org.name,
         COALESCE(a.decision, 'waiting'), a.person_id = becomuna_auth.actor(), a.created_at
    FROM program_approvals a JOIN persons p ON p.id = a.person_id
    JOIN deployments d ON d.id = a.deployment_id JOIN operations o ON o.id = d.operation_id
    JOIN organizations org ON org.id = o.operator_id
   WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id)
   ORDER BY a.created_at DESC, a.id LIMIT 200
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_program_approvals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_program_approvals() TO becomuna_app;

CREATE FUNCTION becomuna_auth.decide_program_approval(p_session uuid, p_digest text, p_approval uuid, p_approve boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  asked program_approvals%ROWTYPE;
  chosen text := CASE WHEN p_approve THEN 'approved' ELSE 'declined' END;
BEGIN
  SELECT * INTO asked FROM program_approvals a WHERE a.id = p_approval FOR UPDATE;
  IF NOT FOUND OR p_approve IS NULL OR asked.person_id = actor_id OR becomuna_auth.declared_minor(actor_id)
     OR NOT becomuna_auth.actor_is_self_or_enrollment_guardian(asked.person_id) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE program_approvals SET decision = chosen, decided_at = clock_timestamp(), decided_by = actor_id
   WHERE id = asked.id AND decision IS DISTINCT FROM chosen;
  RETURN chosen;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.decide_program_approval(uuid, text, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_program_approval(uuid, text, uuid, boolean) TO becomuna_app;

-- A minor cannot buy anything: a parent orders for them.
CREATE FUNCTION becomuna_auth.refuse_minor_buyer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF becomuna_auth.declared_minor(NEW.buyer_person_id) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.refuse_minor_buyer() FROM PUBLIC;
CREATE TRIGGER purchase_orders_minor_buyer BEFORE INSERT ON public.purchase_orders
  FOR EACH ROW WHEN (NEW.buyer_person_id IS NOT NULL) EXECUTE FUNCTION becomuna_auth.refuse_minor_buyer();

-- A child who signs in with a username cannot replace it with an email while
-- they are a minor, which would take the sign-in out of the parent's hands.
CREATE FUNCTION becomuna_auth.keep_child_username() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM account_person_grants g WHERE g.account_id = NEW.account_id
              AND g.grant_kind = 'self' AND g.revoked_at IS NULL AND becomuna_auth.declared_minor(g.person_id)) THEN
    RAISE EXCEPTION 'a parent manages this sign-in' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.keep_child_username() FROM PUBLIC;
CREATE TRIGGER native_access_credentials_child_username BEFORE UPDATE OF email ON public.native_access_credentials
  FOR EACH ROW WHEN (position('@' IN OLD.email) = 0 AND NEW.email IS DISTINCT FROM OLD.email)
  EXECUTE FUNCTION becomuna_auth.keep_child_username();

-- A minor may learn, but not run, staff or administer anything.
CREATE FUNCTION becomuna_auth.refuse_minor_staff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF becomuna_auth.declared_minor(NEW.person_id)
     AND NOT EXISTS (SELECT 1 FROM roles r WHERE r.id = NEW.role_id AND r.code = 'learner') THEN
    RAISE EXCEPTION 'this role requires an adult' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.refuse_minor_staff() FROM PUBLIC;
CREATE TRIGGER role_assignments_minor_staff BEFORE INSERT ON public.role_assignments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.refuse_minor_staff();

-- Whether the reader needs a parent's approval, and whether a parent has
-- accepted being theirs, and
-- the program of a class they are looking at.
CREATE FUNCTION becomuna_auth.my_minor_status(p_class uuid) RETURNS TABLE(minor boolean, guardian_linked boolean, deployment_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT becomuna_auth.declared_minor(becomuna_auth.actor()), EXISTS (
    SELECT 1 FROM guardian_authorities a WHERE a.dependent_id = becomuna_auth.actor() AND a.revoked_at IS NULL
      AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now()) AND a.scope @> '{"enrollment":true}'::jsonb),
    (SELECT c.deployment_id FROM classes c WHERE c.id = p_class AND becomuna_auth.declared_minor(becomuna_auth.actor())
      AND EXISTS (SELECT 1 FROM becomuna_auth.class_registration(c.id)))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_minor_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_minor_status(uuid) TO becomuna_app;
