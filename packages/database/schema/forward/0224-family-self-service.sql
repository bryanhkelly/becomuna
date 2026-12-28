-- Adults create their own account, and families start on their own.
--
-- An adult without an account verifies their email with a one-time code and
-- receives a personal account. It belongs to no organization, enrolls nobody
-- and grants no authority over anyone. The purpose says why they came: to take
-- part themself, or for their children. It decides which pages they are offered
-- first, never what they may read or do.
--
-- A signed-in adult adds a child who has no account. This always creates a new
-- person and never searches for or links an existing one, so it cannot reveal
-- or take over a child another family or school already recorded. The adult
-- vouches for themself: the authority it creates covers enrollment only, and
-- the declaration stays unconfirmed until staff where the child applied or is
-- enrolled confirm the relationship and decide what else it covers.

CREATE TABLE public.account_signups (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  email text NOT NULL,
  given_name text NOT NULL,
  family_name text NOT NULL,
  purpose text NOT NULL,
  token_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  revoked_at timestamptz,
  account_id uuid REFERENCES public.accounts(id),
  person_id uuid REFERENCES public.persons(id),
  CONSTRAINT account_signups_email_check CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  CONSTRAINT account_signups_given_name_check CHECK (given_name = btrim(given_name) AND length(given_name) BETWEEN 1 AND 80),
  CONSTRAINT account_signups_family_name_check CHECK (family_name = btrim(family_name) AND length(family_name) BETWEEN 1 AND 80),
  CONSTRAINT account_signups_purpose_check CHECK (purpose IN ('personal', 'family')),
  CONSTRAINT account_signups_token_digest_check CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT account_signups_failed_attempts_check CHECK (failed_attempts BETWEEN 0 AND 5),
  CONSTRAINT account_signups_outcome_check CHECK (consumed_at IS NULL OR revoked_at IS NULL),
  CONSTRAINT account_signups_consumed_check CHECK (
    (consumed_at IS NULL) = (account_id IS NULL) AND (consumed_at IS NULL) = (person_id IS NULL)
  )
);
CREATE INDEX account_signups_email ON public.account_signups(email);
CREATE INDEX account_signups_expires_at ON public.account_signups(expires_at);
CREATE INDEX account_signups_person_id ON public.account_signups(person_id);
REVOKE ALL ON public.account_signups FROM PUBLIC, becomuna_app;

CREATE TABLE public.guardian_declarations (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  guardian_id uuid NOT NULL REFERENCES public.persons(id),
  dependent_id uuid NOT NULL REFERENCES public.persons(id),
  authority_id uuid NOT NULL REFERENCES public.guardian_authorities(id),
  relationship text NOT NULL,
  birth_date date NOT NULL,
  confirmed_at timestamptz,
  confirmed_by uuid REFERENCES public.persons(id),
  confirmed_organization_id uuid REFERENCES public.organizations(id),
  confirmed_authority_id uuid REFERENCES public.guardian_authorities(id),
  CONSTRAINT guardian_declarations_dependent_id_key UNIQUE (dependent_id),
  CONSTRAINT guardian_declarations_authority_id_key UNIQUE (authority_id),
  CONSTRAINT guardian_declarations_parties_check CHECK (guardian_id <> dependent_id),
  CONSTRAINT guardian_declarations_relationship_check CHECK (relationship IN ('parent', 'legal_guardian', 'foster_parent', 'grandparent', 'other')),
  CONSTRAINT guardian_declarations_confirmation_check CHECK (
    (confirmed_at IS NULL) = (confirmed_by IS NULL)
    AND (confirmed_at IS NULL) = (confirmed_organization_id IS NULL)
    AND (confirmed_at IS NULL) = (confirmed_authority_id IS NULL)
    AND confirmed_by IS DISTINCT FROM guardian_id
  )
);
CREATE INDEX guardian_declarations_guardian_id ON public.guardian_declarations(guardian_id);
REVOKE ALL ON public.guardian_declarations FROM PUBLIC, becomuna_app;

-- Records a pending sign-up for an email that has no account. Returns false,
-- without saying why, when the email already has an account or an open
-- invitation, or has asked too often; the caller answers the same either way.
CREATE FUNCTION becomuna_auth.request_account_signup(
  p_id uuid, p_email text, p_given_name text, p_family_name text, p_purpose text, p_token_digest text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  normalized text := lower(btrim(p_email));
  given text := btrim(p_given_name);
  family text := btrim(p_family_name);
BEGIN
  IF p_id IS NULL OR normalized IS NULL OR normalized !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR length(normalized) > 254
     OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR family IS NULL OR length(family) NOT BETWEEN 1 AND 80
     OR p_purpose IS NULL OR p_purpose NOT IN ('personal', 'family')
     OR p_token_digest IS NULL OR p_token_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'sign-up is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-signup:' || normalized, 0));
  IF EXISTS (SELECT 1 FROM native_access_credentials c WHERE c.email = normalized)
     OR EXISTS (SELECT 1 FROM auth_identities i WHERE i.issuer = 'urn:becomuna:native' AND i.subject = normalized)
     OR EXISTS (
       SELECT 1 FROM native_access_invitations i
        WHERE i.email = normalized AND i.accepted_at IS NULL AND i.revoked_at IS NULL
          AND i.expires_at > clock_timestamp()
     ) THEN
    RETURN false;
  END IF;
  IF (SELECT count(*) FROM account_signups s
       WHERE s.email = normalized AND s.created_at > clock_timestamp() - interval '1 hour') >= 5 THEN
    RETURN false;
  END IF;
  UPDATE account_signups SET revoked_at = clock_timestamp()
   WHERE email = normalized AND consumed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO account_signups (id, email, given_name, family_name, purpose, token_digest, expires_at)
  VALUES (p_id, normalized, given, family, p_purpose, p_token_digest, clock_timestamp() + interval '10 minutes');
  RETURN true;
END $$;

-- Redeems a sign-up code. On a match it creates the person, their account and
-- private access code; otherwise it counts the failed attempt and returns no
-- row.
CREATE FUNCTION becomuna_auth.complete_account_signup(
  p_id uuid, p_email text, p_token_digest text,
  p_person uuid, p_account uuid, p_grant uuid, p_contact uuid,
  p_credential uuid, p_identity uuid, p_credential_hash text
) RETURNS TABLE (account_id uuid, person_id uuid, issuer text, subject text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  normalized text := lower(btrim(p_email));
  signup account_signups%ROWTYPE;
  checked_at timestamptz;
BEGIN
  IF p_id IS NULL OR normalized IS NULL OR normalized = ''
     OR p_person IS NULL OR p_account IS NULL OR p_grant IS NULL OR p_contact IS NULL
     OR p_credential IS NULL OR p_identity IS NULL
     OR p_credential_hash IS NULL OR length(p_credential_hash) > 512 THEN
    RAISE EXCEPTION 'sign-up is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-signup:' || normalized, 0));
  SELECT * INTO signup FROM account_signups s
   WHERE s.id = p_id AND s.email = normalized
     AND s.consumed_at IS NULL AND s.revoked_at IS NULL
   FOR UPDATE;
  checked_at := clock_timestamp();
  IF NOT FOUND OR signup.expires_at <= checked_at OR signup.failed_attempts >= 5 THEN
    RETURN;
  END IF;
  IF signup.token_digest IS DISTINCT FROM p_token_digest THEN
    UPDATE account_signups SET failed_attempts = failed_attempts + 1 WHERE id = p_id;
    RETURN;
  END IF;
  -- An account made for this email since the code was sent wins.
  IF EXISTS (SELECT 1 FROM native_access_credentials c WHERE c.email = normalized)
     OR EXISTS (SELECT 1 FROM auth_identities i WHERE i.issuer = 'urn:becomuna:native' AND i.subject = normalized) THEN
    UPDATE account_signups SET revoked_at = checked_at WHERE id = p_id;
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

  UPDATE account_signups
     SET consumed_at = checked_at, account_id = p_account, person_id = p_person
   WHERE id = p_id;

  account_id := p_account;
  person_id := p_person;
  issuer := 'urn:becomuna:native';
  subject := normalized;
  RETURN NEXT;
END $$;

-- How the signed-in person takes part without a role from a school. Family:
-- they hold a current guardian authority, or created their account for their
-- children. Learner: they are or were enrolled themself. It decides which pages
-- they are offered, never what they may read.
CREATE FUNCTION becomuna_auth.actor_participation(OUT family boolean, OUT learner boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM guardian_authorities a
     WHERE a.guardian_id = becomuna_auth.actor() AND a.revoked_at IS NULL
       AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
  ) OR EXISTS (
    SELECT 1 FROM account_signups s
     WHERE s.person_id = becomuna_auth.actor() AND s.consumed_at IS NOT NULL
       AND s.purpose = 'family'
  ), EXISTS (
    SELECT 1 FROM enrollments e
     WHERE e.person_id = becomuna_auth.actor() AND e.state IN ('pending', 'active', 'completed')
  )
$$;

-- Adds a child without an account. Repeating the same declaration returns the
-- same child.
CREATE FUNCTION becomuna_auth.declare_child(
  p_session uuid, p_digest text, p_declaration uuid, p_person uuid, p_authority uuid,
  p_given_name text, p_family_name text, p_birth_date date, p_relationship text
) RETURNS TABLE (declaration_id uuid, person_id uuid, authority_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  given text := btrim(p_given_name);
  family text := btrim(p_family_name);
  existing guardian_declarations%ROWTYPE;
  child persons%ROWTYPE;
  added_at timestamptz;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_declaration IS NULL OR p_person IS NULL OR p_authority IS NULL
     OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR family IS NULL OR length(family) NOT BETWEEN 1 AND 80
     OR p_birth_date IS NULL OR p_birth_date > CURRENT_DATE
     OR p_birth_date <= (CURRENT_DATE - interval '18 years')::date
     OR p_relationship IS NULL
     OR p_relationship NOT IN ('parent', 'legal_guardian', 'foster_parent', 'grandparent', 'other') THEN
    RAISE EXCEPTION 'child details are not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('declare-child:' || actor_id::text, 0));
  SELECT * INTO existing FROM guardian_declarations d WHERE d.id = p_declaration;
  IF FOUND THEN
    SELECT * INTO child FROM persons p WHERE p.id = existing.dependent_id;
    IF existing.guardian_id IS DISTINCT FROM actor_id
       OR existing.birth_date IS DISTINCT FROM p_birth_date
       OR existing.relationship IS DISTINCT FROM p_relationship
       OR child.given_name IS DISTINCT FROM given OR child.family_name IS DISTINCT FROM family THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.dependent_id,
      COALESCE(existing.confirmed_authority_id, existing.authority_id);
    RETURN;
  END IF;
  -- The same child added twice by mistake, compared only with this guardian's
  -- own current children.
  IF EXISTS (
    SELECT 1 FROM guardian_declarations d
      JOIN persons p ON p.id = d.dependent_id
      JOIN guardian_authorities a
        ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id) AND a.revoked_at IS NULL
     WHERE d.guardian_id = actor_id AND d.birth_date = p_birth_date
       AND lower(p.given_name) = lower(given) AND lower(p.family_name) = lower(family)
  ) THEN
    RAISE EXCEPTION 'child already added' USING ERRCODE = 'unique_violation';
  END IF;
  -- Bounds what one account can create.
  IF (SELECT count(*) FROM guardian_declarations d WHERE d.guardian_id = actor_id) >= 20 THEN
    RAISE EXCEPTION 'too many children added' USING ERRCODE = 'check_violation';
  END IF;
  added_at := now();
  INSERT INTO persons (id, given_name, family_name, status)
  VALUES (p_person, given, family, 'active');
  INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from)
  VALUES (p_authority, actor_id, p_person, '{"enrollment":true}'::jsonb, actor_id, added_at);
  INSERT INTO guardian_declarations (id, guardian_id, dependent_id, authority_id, relationship, birth_date)
  VALUES (p_declaration, actor_id, p_person, p_authority, p_relationship, p_birth_date);
  RETURN QUERY SELECT p_declaration, p_person, p_authority;
END $$;

-- A school that receives an application from a child a guardian added, or
-- enrolls them, records the birth date the guardian gave. Audience and age
-- rules read it there. A birth date the school recorded itself is never
-- replaced.
CREATE FUNCTION becomuna_auth.record_declared_birth_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'applications' AND NEW.state <> 'submitted' THEN
    RETURN NEW;
  END IF;
  INSERT INTO person_operation_profiles (id, person_id, operation_id, display_name, birth_date)
  SELECT gen_random_uuid(), p.id, dep.operation_id, p.given_name || ' ' || p.family_name, d.birth_date
    FROM guardian_declarations d
    JOIN persons p ON p.id = d.dependent_id
    JOIN deployments dep ON dep.id = NEW.deployment_id
   WHERE d.dependent_id = NEW.person_id
  ON CONFLICT (person_id, operation_id) DO UPDATE SET birth_date = EXCLUDED.birth_date
   WHERE person_operation_profiles.birth_date IS NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER applications_declared_birth_date
  AFTER INSERT OR UPDATE OF state ON public.applications
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.record_declared_birth_date();
CREATE TRIGGER enrollments_declared_birth_date
  AFTER INSERT ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.record_declared_birth_date();

-- Whether the signed-in person decides on applications or enrollment at an
-- operation of the organization where the learner applied or is enrolled.
CREATE FUNCTION becomuna_auth.actor_confirms_guardian_of(
  p_organization uuid, p_learner uuid, p_lead boolean
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM operations op
      JOIN deployments dep ON dep.operation_id = op.id
     WHERE op.operator_id = p_organization AND op.status = 'active'
       AND (
         EXISTS (SELECT 1 FROM applications a
                  WHERE a.deployment_id = dep.id AND a.person_id = p_learner
                    AND a.state IN ('submitted', 'under_review', 'decided'))
         OR EXISTS (SELECT 1 FROM enrollments e
                     WHERE e.deployment_id = dep.id AND e.person_id = p_learner
                       AND e.state IN ('pending', 'active')
                       AND (e.ends_at IS NULL OR e.ends_at > now()))
       )
       AND (
         becomuna_auth.actor_leads_operation_site(op.id)
         OR (NOT p_lead AND EXISTS (
           SELECT 1 FROM entity_refs r
            WHERE r.kind = 'operation' AND r.operation_id = op.id
              AND becomuna_auth.actor_covers(r.id, 'write_enrollment')))
       )
  )
$$;

-- Guardians who added a child themselves and wait for the school to confirm.
CREATE FUNCTION becomuna_auth.guardian_declarations_to_confirm(
  p_organization uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  declaration_id uuid, declared_at timestamptz, relationship text,
  guardian_id uuid, guardian_given_name text, guardian_family_name text, guardian_email text,
  learner_id uuid, learner_given_name text, learner_family_name text, birth_date date,
  can_grant_all boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT d.id, d.created_at, d.relationship,
         g.id, g.given_name, g.family_name,
         (SELECT c.value FROM person_contacts c
           WHERE c.person_id = g.id AND c.kind = 'email' AND c.verified_at IS NOT NULL
           ORDER BY c.verified_at DESC, c.id LIMIT 1),
         p.id, p.given_name, p.family_name, d.birth_date,
         becomuna_auth.actor_confirms_guardian_of(p_organization, p.id, true)
    FROM guardian_declarations d
    JOIN guardian_authorities a ON a.id = d.authority_id AND a.revoked_at IS NULL
    JOIN persons g ON g.id = d.guardian_id
    JOIN persons p ON p.id = d.dependent_id
   WHERE d.confirmed_at IS NULL
     AND d.guardian_id IS DISTINCT FROM becomuna_auth.actor()
     AND (p_after IS NULL OR d.id > p_after)
     AND becomuna_auth.actor_confirms_guardian_of(p_organization, d.dependent_id, false)
   ORDER BY d.id
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101)
$$;

-- Staff confirm the relationship and choose what it covers. The confirmed
-- authority replaces the self-declared one. Custody, health and learning
-- support need someone who leads where the child learns.
CREATE FUNCTION becomuna_auth.confirm_guardian_declaration(
  p_session uuid, p_digest text, p_organization uuid, p_declaration uuid,
  p_authority uuid, p_scope jsonb
) RETURNS TABLE (declaration_id uuid, authority_id uuid, scope jsonb, confirmed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  declaration guardian_declarations%ROWTYPE;
  confirmed guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR jsonb_typeof(p_scope) IS DISTINCT FROM 'object'
     OR NOT p_scope @> '{"enrollment":true}'::jsonb
     OR EXISTS (
       SELECT 1 FROM jsonb_each(p_scope) AS permission(key, value)
        WHERE permission.key NOT IN (
          'attendance', 'conference', 'custody', 'enrollment', 'gradebook', 'health',
          'instruction', 'learning', 'purchase', 'support', 'academic_records', 'credentials'
        ) OR jsonb_typeof(permission.value) IS DISTINCT FROM 'boolean'
     ) THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO declaration FROM guardian_declarations d WHERE d.id = p_declaration FOR UPDATE;
  IF NOT FOUND OR declaration.guardian_id = actor_id
     OR NOT becomuna_auth.actor_confirms_guardian_of(p_organization, declaration.dependent_id, false)
     OR ((p_scope @> '{"custody":true}' OR p_scope @> '{"health":true}' OR p_scope @> '{"support":true}')
         AND NOT becomuna_auth.actor_confirms_guardian_of(p_organization, declaration.dependent_id, true)) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF declaration.confirmed_at IS NOT NULL THEN
    SELECT * INTO confirmed FROM guardian_authorities a WHERE a.id = declaration.confirmed_authority_id;
    IF declaration.confirmed_authority_id IS DISTINCT FROM p_authority
       OR declaration.confirmed_organization_id IS DISTINCT FROM p_organization
       OR confirmed.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT declaration.id, confirmed.id, confirmed.scope, declaration.confirmed_at;
    RETURN;
  END IF;
  -- The guardian ended their own access since: there is nothing to confirm.
  UPDATE guardian_authorities SET revoked_at = clock_timestamp()
   WHERE id = declaration.authority_id AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'guardian declaration has ended' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from)
  VALUES (p_authority, declaration.guardian_id, declaration.dependent_id, p_scope, actor_id, now());
  UPDATE guardian_declarations d
     SET confirmed_at = clock_timestamp(), confirmed_by = actor_id,
         confirmed_organization_id = p_organization, confirmed_authority_id = p_authority
   WHERE d.id = declaration.id
  RETURNING * INTO declaration;
  RETURN QUERY SELECT declaration.id, p_authority, p_scope, declaration.confirmed_at;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_declared_birth_date() FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.actor_confirms_guardian_of(uuid, uuid, boolean) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.request_account_signup(uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.complete_account_signup(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_participation() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.declare_child(uuid, text, uuid, uuid, uuid, text, text, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.guardian_declarations_to_confirm(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.confirm_guardian_declaration(uuid, text, uuid, uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_account_signup(uuid, text, text, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_account_signup(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_participation() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.declare_child(uuid, text, uuid, uuid, uuid, text, text, date, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.guardian_declarations_to_confirm(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.confirm_guardian_declaration(uuid, text, uuid, uuid, uuid, jsonb) TO becomuna_app;
