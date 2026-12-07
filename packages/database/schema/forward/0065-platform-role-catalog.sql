-- Install the canonical platform role catalog independently of demo fixtures.
-- This migration does not create accounts, identities, invitations or assignments.
DO $$
DECLARE
  platform_role uuid;
BEGIN
  platform_role := becomuna_auth.ensure_role(
    'platform_operator', 'Platform Super Administrator'
  );
  PERFORM becomuna_auth.ensure_role_permission(
    platform_role, 'establish_organization'
  );
  PERFORM becomuna_auth.ensure_role_permission(
    platform_role, 'administer_accounts'
  );
END
$$;
