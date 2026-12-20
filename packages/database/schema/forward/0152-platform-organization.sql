-- The platform organization, and People that belongs to each person.
--
-- Becomuna runs itself as an organization. The organization that platform
-- administrators are assigned in is marked as the platform organization, and
-- every platform administrator administers it like any other organization:
-- they see its people, invite platform staff with a role, and every change
-- is a role assignment with its audit history. Being a member of the
-- platform organization gives no access to any other organization.
--
-- People belongs to a person. my_people_destinations tells the People page
-- which organizations' people the signed-in person may read, which of them
-- they may invite into, and whether they may search platform accounts.
--
-- platform_find_accounts finds any account by name or email for a person
-- who administers accounts. It never lists everyone: it needs at least two
-- characters, returns at most 50 people, and records every search, with
-- its text and the number of people found, as an audit event. Each person's
-- organizations are those they hold a role in, have a profile in or are
-- enrolled in a class of.

-- ---------------------------------------------------------------------------
-- 1. The platform organization.
-- ---------------------------------------------------------------------------

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS is_platform boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS organizations_one_platform
  ON public.organizations (is_platform) WHERE is_platform;

-- The platform organization is the one organization platform administrators
-- are assigned in. A database with none has no platform organization yet.
DO $$
DECLARE candidates uuid[];
BEGIN
  SELECT array_agg(DISTINCT scope.organization_id) INTO candidates
  FROM public.role_assignments ra
  JOIN public.roles r ON r.id = ra.role_id
  JOIN public.entity_refs scope ON scope.id = ra.scope_id AND scope.kind = 'organization'
  WHERE r.code = 'platform_operator' AND ra.revoked_at IS NULL;
  IF cardinality(candidates) > 1 THEN
    RAISE EXCEPTION 'platform administrators are assigned in more than one organization';
  END IF;
  IF cardinality(candidates) = 1 THEN
    UPDATE public.organizations SET is_platform = true
    WHERE id = candidates[1] AND NOT is_platform;
  END IF;
END $$;

-- Each active platform administrator also administers the platform
-- organization. Each assignment made here is audited.
DO $$
DECLARE
  admin_role uuid;
  platform_ref uuid;
  holder record;
  assignment uuid;
BEGIN
  SELECT id INTO admin_role FROM public.roles WHERE code = 'organization_administrator';
  SELECT er.id INTO platform_ref
  FROM public.organizations o
  JOIN public.entity_refs er ON er.organization_id = o.id AND er.kind = 'organization'
  WHERE o.is_platform;
  IF admin_role IS NULL OR platform_ref IS NULL THEN
    RETURN;
  END IF;
  FOR holder IN
    SELECT DISTINCT ra.person_id
    FROM public.role_assignments ra
    JOIN public.roles r ON r.id = ra.role_id
    WHERE r.code = 'platform_operator' AND ra.scope_id = platform_ref
      AND ra.revoked_at IS NULL AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND NOT EXISTS (
        SELECT 1 FROM public.role_assignments existing
        WHERE existing.person_id = ra.person_id AND existing.role_id = admin_role
          AND existing.scope_id = platform_ref AND existing.revoked_at IS NULL
          AND (existing.valid_to IS NULL OR existing.valid_to > now())
      )
  LOOP
    assignment := gen_random_uuid();
    INSERT INTO public.role_assignments (id, person_id, role_id, scope_id, valid_from)
    VALUES (assignment, holder.person_id, admin_role, platform_ref, clock_timestamp());
    INSERT INTO public.audit_events (id, actor_id, scope_id, action, object_type, object_id, occurred_at, details)
    VALUES (
      gen_random_uuid(), NULL, platform_ref, 'role_assignment.granted', 'role_assignment',
      assignment, clock_timestamp(),
      jsonb_build_object(
        'personId', holder.person_id,
        'roleCode', 'organization_administrator',
        'source', '0152-platform-organization',
        'reason', 'Platform administrators administer the platform organization.'
      )
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Where the signed-in person's People come from, and where they may add.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.my_people_destinations()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT jsonb_build_object(
    'organizations', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'organizationId', o.id,
          'name', o.name,
          'platform', o.is_platform,
          'canInvite', becomuna_auth.actor_has_organization_permission(o.id, 'manage_organization')
        ) ORDER BY o.is_platform, lower(o.name), o.id)
      FROM organizations o
      WHERE o.status IN ('draft', 'active')
        AND becomuna_auth.actor_has_any_directory(o.id)
    ), '[]'::jsonb),
    'platformAccounts', becomuna_auth.actor_has_permission('administer_accounts')
  )
$$;

-- ---------------------------------------------------------------------------
-- 3. Finding any account on the platform, for account administrators.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.platform_find_accounts(
  p_session uuid, p_digest text, p_query text, p_limit integer
) RETURNS TABLE (
  person_id uuid,
  given_name text,
  family_name text,
  preferred_name text,
  email text,
  account_status text,
  organizations jsonb
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  needle text := lower(btrim(coalesce(p_query, '')));
  found integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('administer_accounts') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF length(needle) < 2 OR length(needle) > 120 THEN
    RAISE EXCEPTION 'search is not valid' USING ERRCODE = 'check_violation';
  END IF;

  RETURN QUERY
  SELECT p.id, p.given_name, p.family_name, p.preferred_name,
    coalesce(
      (SELECT c.value FROM person_contacts c
       WHERE c.person_id = p.id AND c.kind = 'email'
       ORDER BY c.verified_at NULLS LAST, c.created_at, c.id LIMIT 1),
      (SELECT nc.email FROM native_access_credentials nc
       WHERE nc.account_id = a.id AND nc.disabled_at IS NULL
       ORDER BY nc.created_at LIMIT 1)
    ),
    a.status,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('organizationId', o.id, 'name', o.name)
        ORDER BY lower(o.name), o.id)
      FROM organizations o
      WHERE o.id IN (
        SELECT becomuna_auth.organization_of_ref(ra.scope_id)
        FROM role_assignments ra
        WHERE ra.person_id = p.id AND ra.revoked_at IS NULL
          AND (ra.valid_to IS NULL OR ra.valid_to > now())
        UNION
        SELECT op.operator_id
        FROM person_operation_profiles pp
        JOIN operations op ON op.id = pp.operation_id
        WHERE pp.person_id = p.id
        UNION
        SELECT op.operator_id
        FROM class_enrollments ce
        JOIN classes cl ON cl.id = ce.class_id
        JOIN deployments d ON d.id = cl.deployment_id
        JOIN operations op ON op.id = d.operation_id
        WHERE ce.person_id = p.id
      )
    ), '[]'::jsonb)
  FROM persons p
  JOIN account_person_grants g
    ON g.person_id = p.id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
  JOIN accounts a ON a.id = g.account_id
  WHERE p.status <> 'anonymized'
    AND (
      strpos(lower(p.given_name || ' ' || p.family_name), needle) > 0
      OR strpos(lower(coalesce(p.preferred_name, '')), needle) > 0
      OR EXISTS (
        SELECT 1 FROM person_contacts c
        WHERE c.person_id = p.id AND c.kind = 'email' AND strpos(lower(c.value), needle) > 0
      )
      OR EXISTS (
        SELECT 1 FROM native_access_credentials nc
        WHERE nc.account_id = a.id AND strpos(nc.email, needle) > 0
      )
    )
  ORDER BY lower(p.family_name), lower(p.given_name), p.id
  LIMIT greatest(1, least(coalesce(p_limit, 25), 50));
  GET DIAGNOSTICS found = ROW_COUNT;

  INSERT INTO audit_events (id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (
    gen_random_uuid(), actor_id,
    (SELECT er.id FROM organizations o
     JOIN entity_refs er ON er.organization_id = o.id AND er.kind = 'organization'
     WHERE o.is_platform),
    'platform.accounts.searched', 'person', actor_id, clock_timestamp(),
    jsonb_build_object('query', needle, 'found', found),
    p_session
  );
  RETURN;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.my_people_destinations() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.platform_find_accounts(uuid, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_people_destinations() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.platform_find_accounts(uuid, text, text, integer) TO becomuna_app;
