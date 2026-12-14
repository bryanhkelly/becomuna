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
     OR invitation_row.person_id IS DISTINCT FROM assignment_row.person_id THEN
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

REVOKE ALL ON FUNCTION becomuna_auth.withdraw_native_access_invitation(uuid, text, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_native_access_invitation(uuid, text, uuid, uuid, uuid) TO becomuna_app;
