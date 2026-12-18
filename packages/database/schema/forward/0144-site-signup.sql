-- Self-service site creation.
--
-- Anyone can create a site. A new person verifies their email with a one-time
-- code before anything is created; the code's redemption creates their person,
-- account, private access code, a new organization, an operation and the site
-- in one transaction, and makes them administrator of that organization only.
-- A signed-in person creates a site the same way without the email step.
--
-- Creating a site never publishes a website, creates a program or opens
-- enrollment, and grants no authority over any other organization.

CREATE TABLE public.site_signups (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  email text NOT NULL,
  given_name text NOT NULL,
  family_name text NOT NULL,
  site_name text NOT NULL,
  organization_name text,
  timezone text NOT NULL,
  site_kind text NOT NULL,
  token_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  revoked_at timestamptz,
  account_id uuid REFERENCES public.accounts(id),
  organization_id uuid REFERENCES public.organizations(id),
  site_id uuid REFERENCES public.sites(id),
  CONSTRAINT site_signups_email_check CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  CONSTRAINT site_signups_given_name_check CHECK (given_name = btrim(given_name) AND length(given_name) BETWEEN 1 AND 80),
  CONSTRAINT site_signups_family_name_check CHECK (family_name = btrim(family_name) AND length(family_name) BETWEEN 1 AND 80),
  CONSTRAINT site_signups_site_name_check CHECK (site_name = btrim(site_name) AND length(site_name) BETWEEN 2 AND 160),
  CONSTRAINT site_signups_organization_name_check CHECK (organization_name IS NULL OR (organization_name = btrim(organization_name) AND length(organization_name) BETWEEN 2 AND 160)),
  CONSTRAINT site_signups_site_kind_check CHECK (site_kind IN ('physical', 'virtual')),
  CONSTRAINT site_signups_token_digest_check CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT site_signups_failed_attempts_check CHECK (failed_attempts BETWEEN 0 AND 5),
  CONSTRAINT site_signups_outcome_check CHECK (consumed_at IS NULL OR revoked_at IS NULL),
  CONSTRAINT site_signups_consumed_check CHECK (
    (consumed_at IS NULL AND account_id IS NULL AND organization_id IS NULL AND site_id IS NULL)
    OR (consumed_at IS NOT NULL AND account_id IS NOT NULL AND organization_id IS NOT NULL AND site_id IS NOT NULL)
  )
);
CREATE INDEX site_signups_email ON public.site_signups(email);
CREATE INDEX site_signups_expires_at ON public.site_signups(expires_at);
REVOKE ALL ON public.site_signups FROM PUBLIC, becomuna_app;

-- Creates the organization, its administrator assignment, one operation and
-- the site, as establish_organization, establish_operation and establish_site
-- do for an authorized administrator. Only the two commands below call it.
CREATE FUNCTION becomuna_auth.found_site(
  p_person uuid,
  p_organization uuid,
  p_operation uuid,
  p_site uuid,
  p_organization_name text,
  p_site_name text,
  p_timezone text,
  p_site_kind text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  organization_ref uuid := gen_random_uuid();
  admin_role uuid;
BEGIN
  -- Effective from the start of this transaction, so a session opened in the
  -- same transaction already holds the new administrator assignment.
  INSERT INTO organizations (id, name, legal_name, status)
  VALUES (p_organization, COALESCE(p_organization_name, p_site_name), NULL, 'active');
  INSERT INTO entity_refs (id, organization_id, kind)
  VALUES (organization_ref, p_organization, 'organization');
  admin_role := becomuna_auth.staff_role('organization_administrator', 'organization');
  INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
  VALUES (gen_random_uuid(), p_person, admin_role, organization_ref, now());

  INSERT INTO operations (id, operator_id, name, kind, status)
  VALUES (p_operation, p_organization, p_site_name, 'other', 'active');
  INSERT INTO entity_refs (id, operation_id, kind)
  VALUES (gen_random_uuid(), p_operation, 'operation');

  INSERT INTO sites (id, name, kind, timezone, status, owner_id)
  VALUES (p_site, p_site_name, p_site_kind, p_timezone, 'active', p_organization);
  INSERT INTO entity_refs (id, site_id, kind) VALUES (gen_random_uuid(), p_site, 'site');
  INSERT INTO operation_sites (id, operation_id, site_id, valid_from)
  VALUES (gen_random_uuid(), p_operation, p_site, now());
  INSERT INTO site_organizations (id, site_id, organization_id, role, valid_from)
  VALUES (gen_random_uuid(), p_site, p_organization, 'owner', now());
END $$;

-- Shared validation of the names, time zone and kind a person gives for a new site.
CREATE FUNCTION becomuna_auth.site_founding_input_valid(
  p_site_name text,
  p_organization_name text,
  p_timezone text,
  p_site_kind text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT p_site_name IS NOT NULL AND p_site_name = btrim(p_site_name)
     AND length(p_site_name) BETWEEN 2 AND 160
     AND (p_organization_name IS NULL OR (p_organization_name = btrim(p_organization_name)
          AND length(p_organization_name) BETWEEN 2 AND 160))
     AND p_site_kind IN ('physical', 'virtual')
     AND p_timezone IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = p_timezone)
$$;

-- Records a pending sign-up for an email that has no account. Returns false,
-- without saying why, when the email already has an account or has asked too
-- often; the caller answers the same either way and sends a code only on true.
CREATE FUNCTION becomuna_auth.request_site_signup(
  p_id uuid,
  p_email text,
  p_given_name text,
  p_family_name text,
  p_site_name text,
  p_organization_name text,
  p_timezone text,
  p_site_kind text,
  p_token_digest text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  normalized text := lower(btrim(p_email));
  given text := btrim(p_given_name);
  family text := btrim(p_family_name);
  site_name text := btrim(p_site_name);
  organization_name text := NULLIF(btrim(COALESCE(p_organization_name, '')), '');
  timezone text := btrim(p_timezone);
BEGIN
  IF p_id IS NULL OR normalized IS NULL OR normalized !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR length(normalized) > 254
     OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR family IS NULL OR length(family) NOT BETWEEN 1 AND 80
     OR NOT becomuna_auth.site_founding_input_valid(site_name, organization_name, timezone, p_site_kind)
     OR p_token_digest IS NULL OR p_token_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'sign-up is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('site-signup:' || normalized, 0));
  IF EXISTS (SELECT 1 FROM native_access_credentials c WHERE c.email = normalized)
     OR EXISTS (SELECT 1 FROM auth_identities i WHERE i.issuer = 'urn:becomuna:native' AND i.subject = normalized)
     OR EXISTS (
       SELECT 1 FROM native_access_invitations i
        WHERE i.email = normalized AND i.accepted_at IS NULL AND i.revoked_at IS NULL
          AND i.expires_at > clock_timestamp()
     ) THEN
    RETURN false;
  END IF;
  IF (SELECT count(*) FROM site_signups s
       WHERE s.email = normalized AND s.created_at > clock_timestamp() - interval '1 hour') >= 5 THEN
    RETURN false;
  END IF;
  UPDATE site_signups SET revoked_at = clock_timestamp()
   WHERE email = normalized AND consumed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO site_signups (
    id, email, given_name, family_name, site_name, organization_name, timezone,
    site_kind, token_digest, expires_at
  ) VALUES (
    p_id, normalized, given, family, site_name, organization_name, timezone,
    p_site_kind, p_token_digest, clock_timestamp() + interval '10 minutes'
  );
  RETURN true;
END $$;

-- Redeems a sign-up code. On a match it creates the person, their account and
-- private access code, the organization, operation and site, and returns the
-- new identity; otherwise it counts the failed attempt and returns no row.
CREATE FUNCTION becomuna_auth.complete_site_signup(
  p_id uuid,
  p_email text,
  p_token_digest text,
  p_person uuid,
  p_account uuid,
  p_grant uuid,
  p_contact uuid,
  p_credential uuid,
  p_identity uuid,
  p_credential_hash text,
  p_organization uuid,
  p_operation uuid,
  p_site uuid
) RETURNS TABLE (
  account_id uuid,
  person_id uuid,
  organization_id uuid,
  operation_id uuid,
  site_id uuid,
  issuer text,
  subject text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  normalized text := lower(btrim(p_email));
  signup site_signups%ROWTYPE;
  checked_at timestamptz;
BEGIN
  IF p_id IS NULL OR normalized IS NULL OR normalized = ''
     OR p_person IS NULL OR p_account IS NULL OR p_grant IS NULL OR p_contact IS NULL
     OR p_credential IS NULL OR p_identity IS NULL OR p_organization IS NULL
     OR p_operation IS NULL OR p_site IS NULL
     OR p_credential_hash IS NULL OR length(p_credential_hash) > 512 THEN
    RAISE EXCEPTION 'sign-up is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('site-signup:' || normalized, 0));
  SELECT * INTO signup FROM site_signups s
   WHERE s.id = p_id AND s.email = normalized
     AND s.consumed_at IS NULL AND s.revoked_at IS NULL
   FOR UPDATE;
  checked_at := clock_timestamp();
  IF NOT FOUND OR signup.expires_at <= checked_at OR signup.failed_attempts >= 5 THEN
    RETURN;
  END IF;
  IF signup.token_digest IS DISTINCT FROM p_token_digest THEN
    UPDATE site_signups SET failed_attempts = failed_attempts + 1 WHERE id = p_id;
    RETURN;
  END IF;
  -- An account made for this email since the code was sent wins.
  IF EXISTS (SELECT 1 FROM native_access_credentials c WHERE c.email = normalized)
     OR EXISTS (SELECT 1 FROM auth_identities i WHERE i.issuer = 'urn:becomuna:native' AND i.subject = normalized) THEN
    UPDATE site_signups SET revoked_at = checked_at WHERE id = p_id;
    RETURN;
  END IF;

  INSERT INTO persons (id, given_name, family_name, status)
  VALUES (p_person, signup.given_name, signup.family_name, 'active');
  INSERT INTO accounts (id, status) VALUES (p_account, 'active');
  INSERT INTO account_person_grants (id, account_id, person_id, grant_kind, purpose, valid_from)
  VALUES (p_grant, p_account, p_person, 'self', NULL, checked_at);
  INSERT INTO person_contacts (id, person_id, kind, value, verified_at)
  VALUES (p_contact, p_person, 'email', normalized, checked_at);
  INSERT INTO native_access_credentials (id, account_id, email, credential_hash, expires_at)
  VALUES (p_credential, p_account, normalized, p_credential_hash, checked_at + interval '365 days');
  INSERT INTO auth_identities (id, account_id, issuer, subject)
  VALUES (p_identity, p_account, 'urn:becomuna:native', normalized);

  PERFORM becomuna_auth.found_site(
    p_person, p_organization, p_operation, p_site,
    signup.organization_name, signup.site_name, signup.timezone, signup.site_kind
  );

  UPDATE site_signups
     SET consumed_at = checked_at, account_id = p_account,
         organization_id = p_organization, site_id = p_site
   WHERE id = p_id;

  account_id := p_account;
  person_id := p_person;
  organization_id := p_organization;
  operation_id := p_operation;
  site_id := p_site;
  issuer := 'urn:becomuna:native';
  subject := normalized;
  RETURN NEXT;
END $$;

-- A signed-in person creates a site in a new organization they administer.
-- Retrying with the same identifiers returns the same site.
CREATE FUNCTION becomuna_auth.establish_own_site(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_operation uuid,
  p_site uuid,
  p_site_name text,
  p_organization_name text,
  p_timezone text,
  p_site_kind text
) RETURNS TABLE (
  organization_id uuid,
  operation_id uuid,
  site_id uuid,
  site_name text,
  organization_name text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  cleaned_site text := btrim(p_site_name);
  cleaned_organization text := NULLIF(btrim(COALESCE(p_organization_name, '')), '');
  cleaned_zone text := btrim(p_timezone);
  existing sites%ROWTYPE;
  existing_organization organizations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_organization IS NULL OR p_operation IS NULL OR p_site IS NULL
     OR NOT becomuna_auth.site_founding_input_valid(cleaned_site, cleaned_organization, cleaned_zone, p_site_kind) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM sites s WHERE s.id = p_site;
  IF FOUND THEN
    SELECT * INTO existing_organization FROM organizations o WHERE o.id = existing.owner_id;
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_site
       OR existing.timezone IS DISTINCT FROM cleaned_zone
       OR existing.kind IS DISTINCT FROM p_site_kind
       OR existing_organization.name IS DISTINCT FROM COALESCE(cleaned_organization, cleaned_site)
       OR NOT EXISTS (
         SELECT 1 FROM operation_sites link
          WHERE link.operation_id = p_operation AND link.site_id = p_site AND link.valid_to IS NULL
       )
       OR NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    organization_id := p_organization;
    operation_id := p_operation;
    site_id := p_site;
    site_name := existing.name;
    organization_name := existing_organization.name;
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization)
     OR EXISTS (SELECT 1 FROM operations o WHERE o.id = p_operation) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  -- Bound how many organizations one person can found in a day.
  IF (SELECT count(*) FROM role_assignments ra
        JOIN roles r ON r.id = ra.role_id
       WHERE ra.person_id = actor_id AND r.code = 'organization_administrator'
         AND ra.created_at > clock_timestamp() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'too many new sites' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.found_site(
    actor_id, p_organization, p_operation, p_site,
    cleaned_organization, cleaned_site, cleaned_zone, p_site_kind
  );
  organization_id := p_organization;
  operation_id := p_operation;
  site_id := p_site;
  site_name := cleaned_site;
  organization_name := COALESCE(cleaned_organization, cleaned_site);
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.found_site(uuid, uuid, uuid, uuid, text, text, text, text) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.site_founding_input_valid(text, text, text, text) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.request_site_signup(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.complete_site_signup(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_own_site(uuid, text, uuid, uuid, uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_site_signup(uuid, text, text, text, text, text, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_site_signup(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_own_site(uuid, text, uuid, uuid, uuid, text, text, text, text) TO becomuna_app;
