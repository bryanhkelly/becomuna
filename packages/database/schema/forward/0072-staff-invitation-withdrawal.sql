-- Bind native invitations to their exact role assignments and withdraw both atomically.
-- Legacy rows remain unbound: their original assignment cannot be established safely.
ALTER TABLE public.native_access_invitations
  ADD COLUMN role_assignment_id uuid,
  ADD CONSTRAINT native_access_invitations_role_assignment_person_fkey
    FOREIGN KEY (role_assignment_id, person_id)
    REFERENCES public.role_assignments(id, person_id);

CREATE INDEX ix_native_access_invitations_role_assignment_id
  ON public.native_access_invitations(role_assignment_id);

COMMENT ON COLUMN public.native_access_invitations.role_assignment_id IS
  'Exact role assignment issued with the invitation; NULL only for unverifiable legacy invitations';

DROP FUNCTION becomuna_auth.issue_native_access_invitation(uuid, text, uuid, uuid, uuid, text, text, timestamptz);

CREATE FUNCTION becomuna_auth.issue_native_access_invitation(
  p_session uuid,
  p_digest text,
  p_invitation uuid,
  p_assignment uuid,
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
  IF p_invitation IS NULL OR p_assignment IS NULL OR p_organization IS NULL OR p_person IS NULL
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
    WHERE ra.id = p_assignment
      AND ra.person_id = p_person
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
       OR existing.role_assignment_id IS DISTINCT FROM p_assignment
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
    id, account_id, person_id, organization_id, role_assignment_id, email,
    token_digest, expires_at, created_by_person_id
  ) VALUES (
    p_invitation, target_account.id, p_person, p_organization, p_assignment,
    normalized, p_token_digest, p_expires_at, actor_id
  );
  invitation_id := p_invitation;
  account_id := target_account.id;
  person_id := p_person;
  email := normalized;
  expires_at := p_expires_at;
  RETURN NEXT;
END $$;

-- Withdraw a pending native access invitation and its exact role assignment atomically.
-- Reuse the existing records and manager scope; no new invitation or grant model.
CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_native_access_invitation(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_invitation uuid,
  p_assignment uuid
) RETURNS TABLE (
  invitation_id uuid,
  assignment_id uuid,
  state text,
  withdrawn_at timestamptz
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  invitation_row native_access_invitations%ROWTYPE;
  assignment_row role_assignments%ROWTYPE;
  effective_withdrawal timestamptz;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_organization IS NULL OR p_invitation IS NULL OR p_assignment IS NULL THEN
    RAISE EXCEPTION 'invitation is not valid' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO assignment_row
    FROM role_assignments
   WHERE id = p_assignment
   FOR UPDATE;
  IF NOT FOUND
     OR becomuna_auth.organization_of_ref(assignment_row.scope_id) IS DISTINCT FROM p_organization
     OR NOT becomuna_auth.actor_covers(assignment_row.scope_id, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO invitation_row
    FROM native_access_invitations
   WHERE id = p_invitation
   FOR UPDATE;
  IF NOT FOUND
     OR invitation_row.organization_id IS DISTINCT FROM p_organization
     OR invitation_row.person_id IS DISTINCT FROM assignment_row.person_id
     OR invitation_row.role_assignment_id IS DISTINCT FROM p_assignment THEN
    RAISE EXCEPTION 'invitation access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Acceptance is terminal. A role-only revocation may be completed here so it
  -- cannot leave a pending native invitation redeemable.
  IF invitation_row.accepted_at IS NOT NULL
     OR assignment_row.valid_from IS DISTINCT FROM 'infinity'::timestamptz THEN
    RAISE EXCEPTION 'invitation is not pending' USING ERRCODE = 'check_violation';
  END IF;
  IF invitation_row.revoked_at IS NOT NULL
     AND assignment_row.revoked_at IS NULL THEN
    RAISE EXCEPTION 'invitation withdrawal is inconsistent' USING ERRCODE = 'check_violation';
  END IF;

  effective_withdrawal := COALESCE(invitation_row.revoked_at, clock_timestamp());
  IF invitation_row.revoked_at IS NULL THEN
    UPDATE native_access_invitations
       SET revoked_at = effective_withdrawal
     WHERE id = invitation_row.id;
  END IF;
  IF assignment_row.revoked_at IS NULL THEN
    UPDATE role_assignments
       SET revoked_at = effective_withdrawal
     WHERE id = assignment_row.id;
  END IF;

  invitation_id := invitation_row.id;
  assignment_id := assignment_row.id;
  state := 'withdrawn';
  withdrawn_at := effective_withdrawal;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.issue_native_access_invitation(uuid, text, uuid, uuid, uuid, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_native_access_invitation(uuid, text, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_native_access_invitation(uuid, text, uuid, uuid, uuid, uuid, text, text, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_native_access_invitation(uuid, text, uuid, uuid, uuid) TO becomuna_app;
