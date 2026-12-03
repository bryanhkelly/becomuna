-- Pending-account identity provisioning.
-- A covered pending invitation and a pending account are required to create a binding.
-- The issuer and subject are the verified external identity supplied by the API after jwtVerify.
-- An already-active account cannot receive a new identity. Exact replay returns the existing row.
-- Role acceptance does not mark a contact verified. verified_at follows a matching verified email.

DROP FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text);

CREATE FUNCTION becomuna_auth.bind_staff_identity(
  p_session uuid,
  p_digest text,
  p_identity uuid,
  p_organization uuid,
  p_person uuid,
  p_issuer text,
  p_subject text,
  p_verified_email text
) RETURNS TABLE (
  identity_id uuid,
  person_id uuid,
  issuer text,
  account_status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  acct accounts%ROWTYPE;
  existing auth_identities%ROWTYPE;
  cleaned_issuer text;
  cleaned_subject text;
  verified_email text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_issuer := btrim(p_issuer);
  cleaned_subject := btrim(p_subject);
  verified_email := lower(btrim(p_verified_email));
  IF p_identity IS NULL OR p_organization IS NULL OR p_person IS NULL
     OR cleaned_issuer IS NULL OR cleaned_issuer = '' OR char_length(cleaned_issuer) > 300
     OR cleaned_subject IS NULL OR cleaned_subject = '' OR char_length(cleaned_subject) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT accounts.* INTO acct
    FROM accounts
    JOIN account_person_grants g ON g.account_id = accounts.id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
   ORDER BY g.valid_from DESC
   LIMIT 1
   FOR UPDATE OF accounts;
  IF acct.id IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM auth_identities WHERE auth_identities.id = p_identity FOR UPDATE;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM role_assignments ra
      WHERE ra.person_id = p_person
        AND ra.revoked_at IS NULL
        AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
        AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    ) THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF existing.account_id IS DISTINCT FROM acct.id
       OR existing.issuer IS DISTINCT FROM cleaned_issuer
       OR existing.subject IS DISTINCT FROM cleaned_subject THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    identity_id := existing.id;
    person_id := p_person;
    issuer := existing.issuer;
    account_status := acct.status;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND ra.valid_from = 'infinity'::timestamptz
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF acct.status = 'disabled' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF acct.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM auth_identities
    WHERE auth_identities.issuer = cleaned_issuer
      AND auth_identities.subject = cleaned_subject
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO auth_identities (id, account_id, issuer, subject)
  VALUES (p_identity, acct.id, cleaned_issuer, cleaned_subject);
  UPDATE accounts SET status = 'active' WHERE accounts.id = acct.id;
  IF verified_email IS NOT NULL AND verified_email <> '' THEN
    UPDATE person_contacts
       SET verified_at = clock_timestamp()
     WHERE person_contacts.person_id = p_person
       AND person_contacts.kind = 'email'
       AND lower(person_contacts.value) = verified_email
       AND person_contacts.verified_at IS NULL;
  END IF;
  identity_id := p_identity;
  person_id := p_person;
  issuer := cleaned_issuer;
  account_status := 'active';
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_role_assignment(
  p_session uuid,
  p_digest text,
  p_assignment uuid
) RETURNS TABLE (
  assignment_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing role_assignments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM role_assignments WHERE id = p_assignment FOR UPDATE;
  IF NOT FOUND OR existing.person_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF existing.valid_from = 'infinity'::timestamptz THEN
    IF NOT EXISTS (
      SELECT 1 FROM accounts
      JOIN account_person_grants g ON g.account_id = accounts.id
      WHERE g.person_id = actor_id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
        AND accounts.status = 'active'
    ) THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE role_assignments SET valid_from = clock_timestamp() WHERE id = existing.id
    RETURNING role_assignments.valid_from INTO existing.valid_from;
  END IF;
  assignment_id := existing.id;
  state := 'active';
  valid_from := existing.valid_from;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text, text) TO becomuna_app;
