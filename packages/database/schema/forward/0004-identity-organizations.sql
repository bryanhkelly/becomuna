-- Identity, organization, site, role, network, and tag commands.
-- Security definer, fixed search path, executable only by becomuna_app.
-- Tags and affiliations do not grant role permissions.
-- 0001, 0002, and 0003 stay immutable; this file is applied by 0004-identity-organizations.

CREATE OR REPLACE FUNCTION becomuna_auth.organization_of_ref(p_ref uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(
    scope.organization_id,
    direct_operation.operator_id,
    deployment_operation.operator_id,
    class_operation.operator_id,
    scope_site.owner_id,
    network.owner_id
  )
  FROM entity_refs scope
  LEFT JOIN operations direct_operation ON direct_operation.id = scope.operation_id
  LEFT JOIN sites scope_site ON scope_site.id = scope.site_id
  LEFT JOIN deployments deployment ON deployment.id = scope.deployment_id
  LEFT JOIN operations deployment_operation ON deployment_operation.id = deployment.operation_id
  LEFT JOIN classes class_row ON class_row.id = scope.class_id
  LEFT JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
  LEFT JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
  LEFT JOIN networks network ON network.id = scope.network_id
  WHERE scope.id = p_ref
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_has_organization_permission(
  p_organization uuid,
  p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND scope.kind = 'organization'
      AND scope.organization_id = p_organization
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.scope_covers(p_authority uuid, p_target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM entity_refs authority
    JOIN entity_refs target ON target.id = p_target
    LEFT JOIN classes target_class ON target_class.id = target.class_id
    LEFT JOIN deployments class_deployment ON class_deployment.id = target_class.deployment_id
    LEFT JOIN deployments target_deployment ON target_deployment.id = target.deployment_id
    LEFT JOIN operation_sites site_link
      ON site_link.site_id = target.site_id
     AND site_link.valid_to IS NULL
    WHERE authority.id = p_authority
      AND (
        authority.id = target.id
        OR (
          authority.kind = 'organization'
          AND becomuna_auth.organization_of_ref(target.id) = authority.organization_id
        )
        OR (
          authority.kind = 'operation'
          AND (
            target.operation_id = authority.operation_id
            OR class_deployment.operation_id = authority.operation_id
            OR target_deployment.operation_id = authority.operation_id
            OR site_link.operation_id = authority.operation_id
          )
        )
        OR (authority.kind = 'site' AND target.site_id = authority.site_id)
        OR (authority.kind = 'network' AND target.network_id = authority.network_id)
        OR (authority.kind = 'class' AND target.class_id = authority.class_id)
      )
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_covers(p_target uuid, p_permission text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.scope_covers(ra.scope_id, p_target)
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_reads_scope(p_target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor_covers(p_target, 'read_directory')
      OR becomuna_auth.actor_covers(p_target, 'manage_organization')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_has_any_directory(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code IN ('read_directory', 'manage_organization')
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_permission(p_code text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE existing_id uuid;
BEGIN
  SELECT id INTO existing_id FROM permissions WHERE code = p_code;
  IF NOT FOUND THEN
    existing_id := gen_random_uuid();
    INSERT INTO permissions (id, code) VALUES (existing_id, p_code);
  END IF;
  RETURN existing_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_role(p_code text, p_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE existing_id uuid;
BEGIN
  SELECT id INTO existing_id FROM roles WHERE code = p_code;
  IF NOT FOUND THEN
    existing_id := gen_random_uuid();
    INSERT INTO roles (id, code, name) VALUES (existing_id, p_code, p_name);
  END IF;
  RETURN existing_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_role_permission(p_role uuid, p_permission text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE permission_uuid uuid;
BEGIN
  permission_uuid := becomuna_auth.ensure_permission(p_permission);
  INSERT INTO role_permissions (id, role_id, permission_id)
  SELECT gen_random_uuid(), p_role, permission_uuid
  WHERE NOT EXISTS (
    SELECT 1 FROM role_permissions existing
    WHERE existing.role_id = p_role AND existing.permission_id = permission_uuid
  );
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_directory(p_organization uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_has_any_directory(p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_manager(p_organization uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.resolve_scope_ref(
  p_organization uuid,
  p_kind text,
  p_id uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE ref uuid; owner uuid;
BEGIN
  IF p_kind = 'organization' THEN
    IF p_id IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE organization_id = p_id AND kind = 'organization';
  ELSIF p_kind = 'operation' THEN
    SELECT operator_id INTO owner FROM operations WHERE id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE operation_id = p_id AND kind = 'operation';
  ELSIF p_kind = 'site' THEN
    SELECT owner_id INTO owner FROM sites WHERE id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE site_id = p_id AND kind = 'site';
  ELSIF p_kind = 'network' THEN
    SELECT owner_id INTO owner FROM networks WHERE id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE network_id = p_id AND kind = 'network';
  ELSIF p_kind = 'class' THEN
    SELECT class_operation.operator_id INTO owner
      FROM classes class_row
      JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
      JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
     WHERE class_row.id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE class_id = p_id AND kind = 'class';
  ELSE
    RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF ref IS NULL THEN
    RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN ref;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE role_id uuid;
BEGIN
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_organization(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_name text,
  p_legal_name text
) RETURNS TABLE (
  id uuid,
  name text,
  legal_name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing organizations%ROWTYPE;
  ref uuid;
  admin_role uuid;
  cleaned_name text;
  cleaned_legal text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_name := btrim(p_name);
  cleaned_legal := NULLIF(btrim(COALESCE(p_legal_name, '')), '');
  IF p_organization IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT becomuna_auth.actor_has_permission('establish_organization')
     AND NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM organizations WHERE organizations.id = p_organization;
  IF FOUND THEN
    PERFORM becomuna_auth.require_manager(p_organization);
    IF existing.name IS DISTINCT FROM cleaned_name OR existing.legal_name IS DISTINCT FROM cleaned_legal THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs
     WHERE organization_id = p_organization AND kind = 'organization';
    id := existing.id;
    name := existing.name;
    legal_name := existing.legal_name;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT becomuna_auth.actor_has_permission('establish_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO organizations (id, name, legal_name, status)
  VALUES (p_organization, cleaned_name, cleaned_legal, 'active');
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, organization_id, kind)
  VALUES (ref, p_organization, 'organization');
  admin_role := becomuna_auth.staff_role('organization_administrator', 'organization');
  INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
  VALUES (gen_random_uuid(), actor_id, admin_role, ref, clock_timestamp());
  id := p_organization;
  name := cleaned_name;
  legal_name := cleaned_legal;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_operation(
  p_session uuid,
  p_digest text,
  p_operation uuid,
  p_organization uuid,
  p_name text,
  p_kind text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  kind text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing operations%ROWTYPE;
  ref uuid;
  cleaned_name text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  IF p_operation IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200
     OR p_kind NOT IN ('school', 'community_learning', 'workforce_training', 'adult_learning', 'youth_learning', 'online_learning', 'other') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM operations WHERE operations.id = p_operation;
  IF FOUND THEN
    IF existing.operator_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs WHERE operation_id = p_operation AND kind = 'operation';
    id := existing.id;
    organization_id := existing.operator_id;
    name := existing.name;
    kind := existing.kind;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO operations (id, operator_id, name, kind, status)
  VALUES (p_operation, p_organization, cleaned_name, p_kind, 'active');
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, operation_id, kind) VALUES (ref, p_operation, 'operation');
  id := p_operation;
  organization_id := p_organization;
  name := cleaned_name;
  kind := p_kind;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_site(
  p_session uuid,
  p_digest text,
  p_site uuid,
  p_organization uuid,
  p_operation uuid,
  p_name text,
  p_kind text,
  p_timezone text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  operation_id uuid,
  name text,
  kind text,
  timezone text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing sites%ROWTYPE;
  ref uuid;
  cleaned_name text;
  cleaned_zone text;
  operator uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  cleaned_zone := btrim(p_timezone);
  SELECT operations.operator_id INTO operator FROM operations WHERE operations.id = p_operation;
  IF operator IS DISTINCT FROM p_organization OR p_site IS NULL OR cleaned_name IS NULL OR cleaned_name = ''
     OR char_length(cleaned_name) > 200 OR cleaned_zone IS NULL OR cleaned_zone = ''
     OR p_kind NOT IN ('physical', 'virtual') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM sites WHERE sites.id = p_site;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind OR existing.timezone IS DISTINCT FROM cleaned_zone
       OR NOT EXISTS (
         SELECT 1 FROM operation_sites link
         WHERE link.operation_id = p_operation AND link.site_id = p_site AND link.valid_to IS NULL
       ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs WHERE site_id = p_site AND kind = 'site';
    id := existing.id;
    organization_id := existing.owner_id;
    operation_id := p_operation;
    name := existing.name;
    kind := existing.kind;
    timezone := existing.timezone;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO sites (id, name, kind, timezone, status, owner_id)
  VALUES (p_site, cleaned_name, p_kind, cleaned_zone, 'active', p_organization);
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, site_id, kind) VALUES (ref, p_site, 'site');
  INSERT INTO operation_sites (id, operation_id, site_id, valid_from)
  SELECT gen_random_uuid(), p_operation, p_site, clock_timestamp()
  WHERE NOT EXISTS (
    SELECT 1 FROM operation_sites link
    WHERE link.operation_id = p_operation AND link.site_id = p_site AND link.valid_to IS NULL
  );
  INSERT INTO site_organizations (id, site_id, organization_id, role, valid_from)
  SELECT gen_random_uuid(), p_site, p_organization, 'owner', clock_timestamp()
  WHERE NOT EXISTS (
    SELECT 1 FROM site_organizations link
    WHERE link.site_id = p_site AND link.organization_id = p_organization
      AND link.role = 'owner' AND link.valid_to IS NULL
  );
  id := p_site;
  organization_id := p_organization;
  operation_id := p_operation;
  name := cleaned_name;
  kind := p_kind;
  timezone := cleaned_zone;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_space(
  p_session uuid,
  p_digest text,
  p_space uuid,
  p_organization uuid,
  p_site uuid,
  p_name text,
  p_kind text,
  p_capacity integer
) RETURNS TABLE (
  id uuid,
  site_id uuid,
  name text,
  kind text,
  status text,
  capacity integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing spaces%ROWTYPE;
  cleaned_name text;
  owner uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  SELECT sites.owner_id INTO owner FROM sites WHERE sites.id = p_site;
  IF owner IS DISTINCT FROM p_organization OR p_space IS NULL OR cleaned_name IS NULL OR cleaned_name = ''
     OR p_kind NOT IN ('classroom', 'hall', 'lab', 'office', 'outdoor', 'virtual', 'other')
     OR (p_capacity IS NOT NULL AND p_capacity < 0) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM spaces WHERE spaces.id = p_space;
  IF FOUND THEN
    IF existing.site_id IS DISTINCT FROM p_site OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind OR existing.capacity IS DISTINCT FROM p_capacity THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    id := existing.id;
    site_id := existing.site_id;
    name := existing.name;
    kind := existing.kind;
    status := existing.status;
    capacity := existing.capacity;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO spaces (id, site_id, name, capacity, kind, status)
  VALUES (p_space, p_site, cleaned_name, p_capacity, p_kind, 'active');
  id := p_space;
  site_id := p_site;
  name := cleaned_name;
  kind := p_kind;
  status := 'active';
  capacity := p_capacity;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.invite_staff(
  p_session uuid,
  p_digest text,
  p_assignment uuid,
  p_person uuid,
  p_account uuid,
  p_grant uuid,
  p_contact uuid,
  p_organization uuid,
  p_given_name text,
  p_family_name text,
  p_email text,
  p_role_code text,
  p_scope_kind text,
  p_scope_id uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  account_id uuid,
  organization_id uuid,
  role_code text,
  scope_kind text,
  scope_id uuid,
  email text,
  state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  role_id uuid;
  scope_ref uuid;
  given text;
  family text;
  cleaned_email text;
  stored_email text;
  stored_role text;
  stored_scope uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  given := btrim(p_given_name);
  family := btrim(p_family_name);
  cleaned_email := lower(btrim(p_email));
  IF p_assignment IS NULL OR p_person IS NULL OR p_account IS NULL OR p_grant IS NULL OR p_contact IS NULL
     OR given IS NULL OR given = '' OR family IS NULL OR family = ''
     OR cleaned_email IS NULL OR cleaned_email !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR p_role_code NOT IN (
       'teacher', 'registrar', 'room_facilitator', 'site_leader', 'learner',
       'guardian', 'partner_administrator'
     ) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  scope_ref := becomuna_auth.resolve_scope_ref(p_organization, p_scope_kind, p_scope_id);
  IF NOT becomuna_auth.actor_covers(scope_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  role_id := becomuna_auth.staff_role(p_role_code, p_scope_kind);
  SELECT * INTO existing FROM role_assignments WHERE role_assignments.id = p_assignment;
  IF FOUND THEN
    SELECT person_contacts.value INTO stored_email
      FROM person_contacts
     WHERE person_contacts.id = p_contact AND person_contacts.person_id = existing.person_id;
    SELECT roles.code INTO stored_role FROM roles WHERE roles.id = existing.role_id;
    stored_scope := existing.scope_id;
    IF existing.person_id IS DISTINCT FROM p_person OR stored_role IS DISTINCT FROM p_role_code
       OR stored_scope IS DISTINCT FROM scope_ref OR stored_email IS DISTINCT FROM cleaned_email
       OR NOT EXISTS (
         SELECT 1 FROM persons
         WHERE persons.id = p_person AND given_name = given AND family_name = family
       ) OR NOT EXISTS (
         SELECT 1 FROM accounts
         JOIN account_person_grants g ON g.account_id = accounts.id
         WHERE accounts.id = p_account AND g.id = p_grant AND g.person_id = p_person AND g.grant_kind = 'self'
       ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    assignment_id := existing.id;
    person_id := existing.person_id;
    account_id := p_account;
    organization_id := p_organization;
    role_code := p_role_code;
    scope_kind := p_scope_kind;
    scope_id := p_scope_id;
    email := cleaned_email;
    state := CASE WHEN existing.revoked_at IS NOT NULL THEN 'revoked'
                  WHEN existing.valid_from = 'infinity'::timestamptz THEN 'pending'
                  ELSE 'active' END;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO persons (id, given_name, family_name, status)
  VALUES (p_person, given, family, 'active');
  INSERT INTO accounts (id, status) VALUES (p_account, 'pending');
  INSERT INTO account_person_grants (id, account_id, person_id, grant_kind, purpose, valid_from)
  VALUES (p_grant, p_account, p_person, 'self', NULL, clock_timestamp());
  INSERT INTO person_contacts (id, person_id, kind, value)
  VALUES (p_contact, p_person, 'email', cleaned_email);
  INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
  VALUES (p_assignment, p_person, role_id, scope_ref, 'infinity');
  assignment_id := p_assignment;
  person_id := p_person;
  account_id := p_account;
  organization_id := p_organization;
  role_code := p_role_code;
  scope_kind := p_scope_kind;
  scope_id := p_scope_id;
  email := cleaned_email;
  state := 'pending';
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.bind_staff_identity(
  p_session uuid,
  p_digest text,
  p_identity uuid,
  p_organization uuid,
  p_person uuid,
  p_issuer text,
  p_subject text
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
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_issuer := btrim(p_issuer);
  cleaned_subject := btrim(p_subject);
  IF p_identity IS NULL OR cleaned_issuer IS NULL OR cleaned_issuer = ''
     OR cleaned_subject IS NULL OR cleaned_subject = '' OR char_length(cleaned_subject) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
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
  SELECT accounts.* INTO acct
    FROM accounts
    JOIN account_person_grants g ON g.account_id = accounts.id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
   ORDER BY g.valid_from DESC
   LIMIT 1;
  IF acct.id IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF acct.status = 'disabled' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM auth_identities WHERE auth_identities.id = p_identity;
  IF FOUND THEN
    IF existing.account_id IS DISTINCT FROM acct.id OR existing.issuer IS DISTINCT FROM cleaned_issuer
       OR existing.subject IS DISTINCT FROM cleaned_subject THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM auth_identities
      WHERE auth_identities.issuer = cleaned_issuer AND auth_identities.subject = cleaned_subject
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO auth_identities (id, account_id, issuer, subject)
    VALUES (p_identity, acct.id, cleaned_issuer, cleaned_subject);
  END IF;
  IF acct.status = 'pending' THEN
    UPDATE accounts SET status = 'active' WHERE accounts.id = acct.id;
    acct.status := 'active';
  END IF;
  identity_id := p_identity;
  person_id := p_person;
  issuer := cleaned_issuer;
  account_status := acct.status;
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
    UPDATE person_contacts SET verified_at = clock_timestamp()
     WHERE person_id = actor_id AND kind = 'email' AND verified_at IS NULL;
  END IF;
  assignment_id := existing.id;
  state := 'active';
  valid_from := existing.valid_from;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_role_assignment(
  p_session uuid,
  p_digest text,
  p_assignment uuid
) RETURNS TABLE (
  assignment_id uuid,
  state text,
  revoked_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  org_id uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM role_assignments WHERE id = p_assignment FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  org_id := becomuna_auth.organization_of_ref(existing.scope_id);
  IF org_id IS NULL OR NOT becomuna_auth.actor_covers(existing.scope_id, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NULL THEN
    UPDATE role_assignments SET revoked_at = clock_timestamp() WHERE id = existing.id
    RETURNING role_assignments.revoked_at INTO existing.revoked_at;
  END IF;
  assignment_id := existing.id;
  state := 'revoked';
  revoked_at := existing.revoked_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_role(
  p_session uuid,
  p_digest text,
  p_assignment uuid,
  p_organization uuid,
  p_person uuid,
  p_role_code text,
  p_scope_kind text,
  p_scope_id uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  role_code text,
  scope_kind text,
  scope_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  role_id uuid;
  scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_assignment IS NULL OR p_role_code NOT IN (
    'teacher', 'registrar', 'organization_administrator', 'partner_administrator',
    'room_facilitator', 'site_leader', 'learner', 'guardian'
  ) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  scope_ref := becomuna_auth.resolve_scope_ref(p_organization, p_scope_kind, p_scope_id);
  IF NOT becomuna_auth.actor_covers(scope_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  role_id := becomuna_auth.staff_role(p_role_code, p_scope_kind);
  SELECT * INTO existing FROM role_assignments WHERE role_assignments.id = p_assignment;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person OR existing.role_id IS DISTINCT FROM role_id
       OR existing.scope_id IS DISTINCT FROM scope_ref THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
    VALUES (p_assignment, p_person, role_id, scope_ref, clock_timestamp());
    existing.valid_from := clock_timestamp();
    existing.revoked_at := NULL;
  END IF;
  assignment_id := p_assignment;
  person_id := p_person;
  role_code := p_role_code;
  scope_kind := p_scope_kind;
  scope_id := p_scope_id;
  state := CASE WHEN existing.revoked_at IS NOT NULL THEN 'revoked' ELSE 'active' END;
  valid_from := COALESCE(existing.valid_from, clock_timestamp());
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_organizations(
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT org.id, org.name, org.status, ref.id
  FROM organizations org
  JOIN entity_refs ref ON ref.organization_id = org.id AND ref.kind = 'organization'
  WHERE becomuna_auth.actor_has_any_directory(org.id)
    AND (p_after IS NULL OR org.id > p_after)
  ORDER BY org.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.get_organization(p_organization uuid)
RETURNS TABLE (
  id uuid,
  name text,
  legal_name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT org.id, org.name, org.legal_name, org.status, ref.id
  FROM organizations org
  JOIN entity_refs ref ON ref.organization_id = org.id AND ref.kind = 'organization'
  WHERE org.id = p_organization;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_operations(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  kind text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT operation_row.id, operation_row.operator_id, operation_row.name, operation_row.kind,
         operation_row.status, ref.id
  FROM operations operation_row
  JOIN entity_refs ref ON ref.operation_id = operation_row.id AND ref.kind = 'operation'
  WHERE operation_row.operator_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR operation_row.id > p_after)
  ORDER BY operation_row.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_sites(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  kind text,
  timezone text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT site.id, site.owner_id, site.name, site.kind, site.timezone, site.status, ref.id
  FROM sites site
  JOIN entity_refs ref ON ref.site_id = site.id AND ref.kind = 'site'
  WHERE site.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR site.id > p_after)
  ORDER BY site.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_spaces(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  site_id uuid,
  name text,
  kind text,
  status text,
  capacity integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT space.id, space.site_id, space.name, space.kind, space.status, space.capacity
  FROM spaces space
  JOIN sites site ON site.id = space.site_id
  JOIN entity_refs ref ON ref.site_id = site.id AND ref.kind = 'site'
  WHERE site.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR space.id > p_after)
  ORDER BY space.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_people(
  p_organization uuid,
  p_limit integer,
  p_after uuid,
  p_role text DEFAULT NULL,
  p_name text DEFAULT NULL
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  role_code text,
  scope_kind text,
  scope_id uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT ra.id, person.id, person.given_name, person.family_name, role_row.code,
         scope.kind,
         COALESCE(scope.organization_id, scope.operation_id, scope.site_id, scope.network_id, scope.class_id),
         ra.valid_from, ra.valid_to
  FROM role_assignments ra
  JOIN persons person ON person.id = ra.person_id
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND becomuna_auth.actor_reads_scope(ra.scope_id)
    AND ra.revoked_at IS NULL
    AND ra.valid_from <= now()
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND (p_role IS NULL OR role_row.code = p_role)
    AND (
      p_name IS NULL
      OR person.given_name ILIKE p_name || '%'
      OR person.family_name ILIKE p_name || '%'
      OR COALESCE(person.preferred_name, '') ILIKE p_name || '%'
    )
    AND (p_after IS NULL OR ra.id > p_after)
  ORDER BY ra.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_role_assignments(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  role_code text,
  scope_kind text,
  scope_id uuid,
  state text,
  valid_from timestamptz,
  valid_to timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT ra.id, person.id, person.given_name, person.family_name, role_row.code, scope.kind,
         COALESCE(scope.organization_id, scope.operation_id, scope.site_id, scope.network_id, scope.class_id),
         CASE
           WHEN ra.revoked_at IS NOT NULL THEN 'revoked'
           WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
           WHEN ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now()) THEN 'active'
           ELSE 'inactive'
         END,
         CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN NULL ELSE ra.valid_from END,
         ra.valid_to,
         ra.revoked_at
  FROM role_assignments ra
  JOIN persons person ON person.id = ra.person_id
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND becomuna_auth.actor_reads_scope(ra.scope_id)
    AND (p_after IS NULL OR ra.id > p_after)
  ORDER BY ra.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_network(
  p_session uuid,
  p_digest text,
  p_network uuid,
  p_organization uuid,
  p_name text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing networks%ROWTYPE;
  ref uuid;
  cleaned_name text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  IF p_network IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM networks WHERE networks.id = p_network;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_name THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs WHERE network_id = p_network AND kind = 'network';
    id := existing.id;
    organization_id := existing.owner_id;
    name := existing.name;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO networks (id, owner_id, name, status)
  VALUES (p_network, p_organization, cleaned_name, 'active');
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, network_id, kind) VALUES (ref, p_network, 'network');
  id := p_network;
  organization_id := p_organization;
  name := cleaned_name;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_networks(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT network.id, network.owner_id, network.name, network.status, ref.id
  FROM networks network
  JOIN entity_refs ref ON ref.network_id = network.id AND ref.kind = 'network'
  WHERE network.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR network.id > p_after)
  ORDER BY network.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_relationship_type(
  p_code text,
  p_source_kind text,
  p_target_kind text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE existing_id uuid;
BEGIN
  SELECT id INTO existing_id FROM relationship_types
   WHERE code = p_code AND source_kind = p_source_kind AND target_kind = p_target_kind;
  IF NOT FOUND THEN
    existing_id := gen_random_uuid();
    INSERT INTO relationship_types (id, code, source_kind, target_kind, requires_acyclic)
    VALUES (existing_id, p_code, p_source_kind, p_target_kind, false);
  END IF;
  RETURN existing_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.propose_affiliation(
  p_session uuid,
  p_digest text,
  p_relationship uuid,
  p_type_code text,
  p_source_organization uuid,
  p_target_kind text,
  p_target_id uuid
) RETURNS TABLE (
  id uuid,
  type_code text,
  state text,
  source_kind text,
  source_id uuid,
  target_kind text,
  target_id uuid,
  valid_from timestamptz,
  valid_to timestamptz,
  accepted_by uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing relationships%ROWTYPE;
  type_id uuid;
  source_ref uuid;
  target_ref uuid;
  source_kind_value text;
  opened timestamptz;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_source_organization);
  IF p_relationship IS NULL OR p_type_code NOT IN ('member_of', 'affiliated_with') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_type_code = 'member_of' AND p_target_kind IS DISTINCT FROM 'network' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_type_code = 'affiliated_with' AND p_target_kind IS DISTINCT FROM 'organization' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  source_kind_value := 'organization';
  source_ref := becomuna_auth.resolve_scope_ref(p_source_organization, 'organization', p_source_organization);
  IF p_target_kind = 'network' THEN
    SELECT entity_refs.id INTO target_ref FROM entity_refs
     WHERE network_id = p_target_id AND kind = 'network';
  ELSE
    SELECT entity_refs.id INTO target_ref FROM entity_refs
     WHERE organization_id = p_target_id AND kind = 'organization';
  END IF;
  IF target_ref IS NULL OR source_ref = target_ref THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  type_id := becomuna_auth.ensure_relationship_type(p_type_code, source_kind_value, p_target_kind);
  SELECT * INTO existing FROM relationships WHERE relationships.id = p_relationship;
  IF FOUND THEN
    IF existing.source_id IS DISTINCT FROM source_ref OR existing.target_id IS DISTINCT FROM target_ref
       OR existing.type_id IS DISTINCT FROM type_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    opened := clock_timestamp();
    INSERT INTO relationships (
      id, source_id, target_id, type_id, state, proposed_by, valid_from
    ) VALUES (
      p_relationship, source_ref, target_ref, type_id, 'proposed', actor_id, opened
    );
    existing.state := 'proposed';
    existing.valid_from := opened;
    existing.valid_to := NULL;
    existing.accepted_by := NULL;
  END IF;
  id := p_relationship;
  type_code := p_type_code;
  state := existing.state;
  source_kind := source_kind_value;
  source_id := p_source_organization;
  target_kind := p_target_kind;
  target_id := p_target_id;
  valid_from := existing.valid_from;
  valid_to := existing.valid_to;
  accepted_by := existing.accepted_by;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.affiliation_target_organization(p_relationship uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN target.kind = 'organization' THEN target.organization_id
    WHEN target.kind = 'network' THEN network.owner_id
    ELSE NULL
  END
  FROM relationships relationship_row
  JOIN entity_refs target ON target.id = relationship_row.target_id
  LEFT JOIN networks network ON network.id = target.network_id
  WHERE relationship_row.id = p_relationship
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_affiliation(
  p_session uuid,
  p_digest text,
  p_relationship uuid
) RETURNS TABLE (
  id uuid,
  state text,
  accepted_by uuid,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing relationships%ROWTYPE;
  target_org uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM relationships WHERE relationships.id = p_relationship FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  target_org := becomuna_auth.affiliation_target_organization(p_relationship);
  PERFORM becomuna_auth.require_manager(target_org);
  IF existing.state = 'accepted' THEN
    id := existing.id;
    state := existing.state;
    accepted_by := existing.accepted_by;
    valid_from := existing.valid_from;
    RETURN NEXT;
    RETURN;
  END IF;
  IF existing.state IS DISTINCT FROM 'proposed' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE relationships
     SET state = 'accepted', accepted_by = actor_id
   WHERE relationships.id = existing.id;
  id := existing.id;
  state := 'accepted';
  accepted_by := actor_id;
  valid_from := existing.valid_from;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_affiliation(
  p_session uuid,
  p_digest text,
  p_relationship uuid
) RETURNS TABLE (
  id uuid,
  state text,
  valid_to timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing relationships%ROWTYPE;
  source_org uuid;
  target_org uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM relationships WHERE relationships.id = p_relationship FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  source_org := becomuna_auth.organization_of_ref(existing.source_id);
  target_org := becomuna_auth.affiliation_target_organization(p_relationship);
  IF NOT (
    becomuna_auth.actor_has_organization_permission(source_org, 'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(target_org, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.state IN ('proposed', 'accepted') THEN
    UPDATE relationships
       SET state = 'revoked', valid_to = clock_timestamp()
     WHERE relationships.id = existing.id
    RETURNING relationships.valid_to INTO existing.valid_to;
    existing.state := 'revoked';
  ELSIF existing.state IS DISTINCT FROM 'revoked' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  id := existing.id;
  state := existing.state;
  valid_to := existing.valid_to;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_affiliations(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  type_code text,
  state text,
  source_kind text,
  source_id uuid,
  target_kind text,
  target_id uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT relationship_row.id, relationship_type.code, relationship_row.state,
         source.kind,
         COALESCE(source.organization_id, source.network_id),
         target.kind,
         COALESCE(target.organization_id, target.network_id, target.site_id, target.operation_id),
         relationship_row.valid_from, relationship_row.valid_to
  FROM relationships relationship_row
  JOIN relationship_types relationship_type ON relationship_type.id = relationship_row.type_id
  JOIN entity_refs source ON source.id = relationship_row.source_id
  JOIN entity_refs target ON target.id = relationship_row.target_id
  WHERE (
    becomuna_auth.organization_of_ref(relationship_row.source_id) = p_organization
    OR becomuna_auth.affiliation_target_organization(relationship_row.id) = p_organization
  )
    AND (
      becomuna_auth.actor_reads_scope(relationship_row.source_id)
      OR becomuna_auth.actor_reads_scope(relationship_row.target_id)
    )
    AND (p_after IS NULL OR relationship_row.id > p_after)
  ORDER BY relationship_row.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_tag(
  p_session uuid,
  p_digest text,
  p_tag uuid,
  p_organization uuid,
  p_label text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  label text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing tags%ROWTYPE;
  cleaned text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned := btrim(p_label);
  IF p_tag IS NULL OR cleaned IS NULL OR cleaned = '' OR char_length(cleaned) > 80 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM tags WHERE tags.id = p_tag;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.label IS DISTINCT FROM cleaned THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    id := existing.id;
    organization_id := existing.owner_id;
    label := existing.label;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO tags (id, owner_id, label) VALUES (p_tag, p_organization, cleaned);
  id := p_tag;
  organization_id := p_organization;
  label := cleaned;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_tags(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  label text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT tag.id, tag.owner_id, tag.label
  FROM tags tag
  WHERE tag.owner_id = p_organization
    AND (p_after IS NULL OR tag.id > p_after)
  ORDER BY tag.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_tag(
  p_session uuid,
  p_digest text,
  p_entity_tag uuid,
  p_organization uuid,
  p_tag uuid,
  p_kind text,
  p_entity uuid
) RETURNS TABLE (
  id uuid,
  tag_id uuid,
  entity_ref_id uuid,
  entity_kind text,
  entity_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing entity_tags%ROWTYPE;
  ref uuid;
  owner uuid;
  assignments_before bigint;
  assignments_after bigint;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT tags.owner_id INTO owner FROM tags WHERE tags.id = p_tag;
  IF owner IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  ref := becomuna_auth.resolve_scope_ref(p_organization, p_kind, p_entity);
  SELECT count(*) INTO assignments_before FROM role_assignments;
  SELECT * INTO existing FROM entity_tags WHERE entity_tags.id = p_entity_tag;
  IF FOUND THEN
    IF existing.tag_id IS DISTINCT FROM p_tag OR existing.entity_id IS DISTINCT FROM ref THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO entity_tags (id, entity_id, tag_id) VALUES (p_entity_tag, ref, p_tag);
  END IF;
  SELECT count(*) INTO assignments_after FROM role_assignments;
  IF assignments_after IS DISTINCT FROM assignments_before THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  id := p_entity_tag;
  tag_id := p_tag;
  entity_ref_id := ref;
  entity_kind := p_kind;
  entity_id := p_entity;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.remove_tag(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_entity_tag uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing entity_tags%ROWTYPE;
  owner uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT * INTO existing FROM entity_tags WHERE id = p_entity_tag;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT tags.owner_id INTO owner FROM tags WHERE tags.id = existing.tag_id;
  IF owner IS DISTINCT FROM p_organization
     OR becomuna_auth.organization_of_ref(existing.entity_id) IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM entity_tags WHERE id = existing.id;
  RETURN existing.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_records(
  p_organization uuid,
  p_tag uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  entity_ref_id uuid,
  kind text,
  entity_id uuid,
  name text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_tag IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM tags WHERE id = p_tag AND owner_id = p_organization
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT ref.id, ref.kind,
         COALESCE(ref.organization_id, ref.site_id, ref.operation_id, ref.network_id),
         COALESCE(org.name, site.name, operation_row.name, network.name)
  FROM entity_refs ref
  LEFT JOIN organizations org ON org.id = ref.organization_id
  LEFT JOIN sites site ON site.id = ref.site_id
  LEFT JOIN operations operation_row ON operation_row.id = ref.operation_id
  LEFT JOIN networks network ON network.id = ref.network_id
  WHERE becomuna_auth.organization_of_ref(ref.id) = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND ref.kind IN ('organization', 'site', 'operation', 'network')
    AND (p_tag IS NULL OR EXISTS (
      SELECT 1 FROM entity_tags et WHERE et.entity_id = ref.id AND et.tag_id = p_tag
    ))
    AND (p_after IS NULL OR ref.id > p_after)
  ORDER BY ref.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_channel_choice(
  p_session uuid,
  p_digest text,
  p_choice uuid,
  p_channel text,
  p_purpose text,
  p_state text
) RETURNS TABLE (
  id uuid,
  channel text,
  purpose text,
  state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing communication_preferences%ROWTYPE;
  cleaned_purpose text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_purpose := btrim(p_purpose);
  IF p_choice IS NULL OR p_channel NOT IN ('email', 'phone', 'mail')
     OR cleaned_purpose IS NULL OR cleaned_purpose = '' OR char_length(cleaned_purpose) > 80
     OR p_state NOT IN ('opted_in', 'opted_out') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM communication_preferences WHERE communication_preferences.id = p_choice;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM actor_id OR existing.channel IS DISTINCT FROM p_channel
       OR existing.purpose IS DISTINCT FROM cleaned_purpose THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    UPDATE communication_preferences
       SET state = p_state
     WHERE communication_preferences.id = p_choice
       AND communication_preferences.state IS DISTINCT FROM p_state;
  ELSE
    IF EXISTS (
      SELECT 1 FROM communication_preferences preference
      WHERE preference.person_id = actor_id
        AND preference.channel = p_channel
        AND preference.purpose = cleaned_purpose
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO communication_preferences (id, person_id, channel, purpose, state)
    VALUES (p_choice, actor_id, p_channel, cleaned_purpose, p_state);
  END IF;
  id := p_choice;
  channel := p_channel;
  purpose := cleaned_purpose;
  state := p_state;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_channel_choices(
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  channel text,
  purpose text,
  state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT preference.id, preference.channel, preference.purpose, preference.state
  FROM communication_preferences preference
  WHERE preference.person_id = becomuna_auth.actor()
    AND (p_after IS NULL OR preference.id > p_after)
  ORDER BY preference.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.account_for_person(p_person uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT accounts.id
  FROM accounts
  JOIN account_person_grants g ON g.account_id = accounts.id
  WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
  ORDER BY g.valid_from DESC
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_account(
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  account_id uuid,
  status text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE acct uuid; acct_status text;
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  acct := becomuna_auth.account_for_person(p_person);
  SELECT accounts.status INTO acct_status FROM accounts WHERE id = acct;
  IF acct IS NULL THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  person_id := p_person;
  account_id := acct;
  status := acct_status;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_account_status(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid,
  p_status text
) RETURNS TABLE (
  person_id uuid,
  account_id uuid,
  status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  acct uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('administer_accounts') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_status NOT IN ('active', 'disabled') OR p_person = actor_id THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  acct := becomuna_auth.account_for_person(p_person);
  IF acct IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE accounts
     SET status = p_status,
         disabled_at = CASE WHEN p_status = 'disabled' THEN clock_timestamp() ELSE NULL END
   WHERE accounts.id = acct
     AND accounts.status IS DISTINCT FROM p_status;
  person_id := p_person;
  account_id := acct;
  status := p_status;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_guardian_authorities(
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  authority_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  scope jsonb,
  verified_by uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT authority.id, person.id, person.given_name, person.family_name, authority.scope,
         authority.verified_by, authority.valid_from, authority.valid_to
  FROM guardian_authorities authority
  JOIN persons person ON person.id = authority.dependent_id
  WHERE authority.guardian_id = becomuna_auth.actor()
    AND authority.revoked_at IS NULL
    AND authority.valid_from <= now()
    AND (authority.valid_to IS NULL OR authority.valid_to > now())
    AND (p_after IS NULL OR authority.id > p_after)
  ORDER BY authority.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_guardian_authority(
  p_session uuid,
  p_digest text,
  p_authority uuid
) RETURNS TABLE (
  authority_id uuid,
  revoked_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority FOR UPDATE;
  IF NOT FOUND OR existing.verified_by IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NULL THEN
    UPDATE guardian_authorities
       SET revoked_at = clock_timestamp()
     WHERE id = existing.id
    RETURNING guardian_authorities.revoked_at INTO existing.revoked_at;
  END IF;
  authority_id := existing.id;
  revoked_at := existing.revoked_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.suspend_organization_access(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  organization_id uuid,
  access text,
  account_status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  acct uuid;
  suspended integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_person = actor_id THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE role_assignments
     SET revoked_at = clock_timestamp()
   WHERE role_assignments.person_id = p_person
     AND role_assignments.revoked_at IS NULL
     AND becomuna_auth.organization_of_ref(role_assignments.scope_id) = p_organization
     AND becomuna_auth.actor_covers(role_assignments.scope_id, 'manage_organization');
  GET DIAGNOSTICS suspended = ROW_COUNT;
  IF suspended = 0 AND NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  acct := becomuna_auth.account_for_person(p_person);
  person_id := p_person;
  organization_id := p_organization;
  access := 'suspended';
  SELECT accounts.status INTO account_status FROM accounts WHERE id = acct;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.restore_organization_access(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  organization_id uuid,
  access text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RAISE EXCEPTION 'organizational access is restored by a new role assignment'
    USING ERRCODE = 'check_violation';
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_guardian_authority(
  p_session uuid,
  p_digest text,
  p_authority uuid,
  p_organization uuid,
  p_guardian uuid,
  p_dependent uuid,
  p_scope jsonb
) RETURNS TABLE (
  authority_id uuid,
  guardian_id uuid,
  dependent_id uuid,
  scope jsonb
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR p_scope IS NULL OR p_guardian IS NULL OR p_dependent IS NULL
     OR p_guardian = p_dependent THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_guardian AND status = 'active')
     OR NOT EXISTS (SELECT 1 FROM persons WHERE id = p_dependent AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_dependent
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority;
  IF FOUND THEN
    IF existing.guardian_id IS DISTINCT FROM p_guardian
       OR existing.dependent_id IS DISTINCT FROM p_dependent
       OR existing.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO guardian_authorities (
      id, guardian_id, dependent_id, scope, verified_by, valid_from
    ) VALUES (
      p_authority, p_guardian, p_dependent, p_scope, actor_id, clock_timestamp()
    );
  END IF;
  authority_id := p_authority;
  guardian_id := p_guardian;
  dependent_id := p_dependent;
  scope := p_scope;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.upsert_person_operation_profile(
  p_session uuid,
  p_digest text,
  p_profile uuid,
  p_organization uuid,
  p_operation uuid,
  p_person uuid,
  p_display_name text,
  p_birth_date date,
  p_local_identifier text
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  operation_id uuid,
  display_name text,
  local_identifier text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing person_operation_profiles%ROWTYPE;
  operation_ref uuid;
  cleaned_name text;
  cleaned_identifier text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_name := btrim(p_display_name);
  cleaned_identifier := NULLIF(btrim(p_local_identifier), '');
  IF p_profile IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  operation_ref := becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation);
  IF NOT (
    becomuna_auth.actor_covers(operation_ref, 'manage_organization')
    OR EXISTS (
      SELECT 1
      FROM role_assignments ra
      JOIN entity_refs scope ON scope.id = ra.scope_id
      JOIN operation_sites link
        ON link.site_id = scope.site_id
       AND link.operation_id = p_operation
       AND link.valid_to IS NULL
      WHERE ra.person_id = p_person
        AND ra.revoked_at IS NULL
        AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    )
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM person_operation_profiles WHERE person_operation_profiles.id = p_profile;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person
       OR existing.operation_id IS DISTINCT FROM p_operation
       OR existing.display_name IS DISTINCT FROM cleaned_name
       OR existing.birth_date IS DISTINCT FROM p_birth_date
       OR existing.local_identifier IS DISTINCT FROM cleaned_identifier THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM person_operation_profiles
      WHERE person_operation_profiles.person_id = p_person
        AND person_operation_profiles.operation_id = p_operation
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO person_operation_profiles (
      id, person_id, operation_id, display_name, birth_date, local_identifier
    ) VALUES (
      p_profile, p_person, p_operation, cleaned_name, p_birth_date, cleaned_identifier
    );
  END IF;
  id := p_profile;
  person_id := p_person;
  operation_id := p_operation;
  display_name := cleaned_name;
  local_identifier := cleaned_identifier;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_person_operation_profiles(
  p_organization uuid,
  p_operation uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  operation_id uuid,
  display_name text,
  birth_date date,
  local_identifier text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  operation_ref uuid;
  show_birth boolean;
BEGIN
  operation_ref := becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation);
  show_birth := becomuna_auth.actor_covers(operation_ref, 'manage_organization')
    OR EXISTS (
      SELECT 1
      FROM operation_sites link
      JOIN entity_refs site_ref ON site_ref.site_id = link.site_id AND site_ref.kind = 'site'
      WHERE link.operation_id = p_operation
        AND link.valid_to IS NULL
        AND becomuna_auth.actor_covers(site_ref.id, 'manage_organization')
    );
  IF NOT (
    becomuna_auth.actor_reads_scope(operation_ref)
    OR EXISTS (
      SELECT 1
      FROM operation_sites link
      JOIN entity_refs site_ref ON site_ref.site_id = link.site_id AND site_ref.kind = 'site'
      WHERE link.operation_id = p_operation
        AND link.valid_to IS NULL
        AND becomuna_auth.actor_reads_scope(site_ref.id)
    )
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT profile.id, profile.person_id, profile.operation_id, profile.display_name,
         CASE WHEN show_birth THEN profile.birth_date ELSE NULL END,
         profile.local_identifier
  FROM person_operation_profiles profile
  WHERE profile.operation_id = p_operation
    AND (p_after IS NULL OR profile.id > p_after)
  ORDER BY profile.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

DO $$
DECLARE platform_role uuid;
BEGIN
  SELECT id INTO platform_role FROM roles WHERE code = 'platform_operator';
  IF platform_role IS NOT NULL THEN
    PERFORM becomuna_auth.ensure_role_permission(platform_role, 'administer_accounts');
  END IF;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.organization_of_ref(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_organization_permission(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.scope_covers(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_covers(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_reads_scope(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_any_directory(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_role(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_role_permission(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_directory(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_manager(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_scope_ref(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.staff_role(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_relationship_type(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.affiliation_target_organization(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.account_for_person(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION becomuna_auth.establish_organization(uuid, text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_operation(uuid, text, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_site(uuid, text, uuid, uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_space(uuid, text, uuid, uuid, uuid, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.invite_staff(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_role_assignment(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_role_assignment(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.assign_role(uuid, text, uuid, uuid, uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_organizations(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.get_organization(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_operations(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_sites(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_spaces(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_people(uuid, integer, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_role_assignments(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_network(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_networks(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.propose_affiliation(uuid, text, uuid, text, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_affiliation(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_affiliation(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_affiliations(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_tag(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_tags(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.assign_tag(uuid, text, uuid, uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.remove_tag(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_records(uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_channel_choice(uuid, text, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_channel_choices(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_account(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_account_status(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.suspend_organization_access(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.restore_organization_access(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_guardian_authority(uuid, text, uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.upsert_person_operation_profile(uuid, text, uuid, uuid, uuid, uuid, text, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_person_operation_profiles(uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_guardian_authorities(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_guardian_authority(uuid, text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.establish_organization(uuid, text, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_operation(uuid, text, uuid, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_site(uuid, text, uuid, uuid, uuid, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_space(uuid, text, uuid, uuid, uuid, text, text, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.invite_staff(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_role_assignment(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_role_assignment(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.assign_role(uuid, text, uuid, uuid, uuid, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_organizations(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_organization(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_operations(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_sites(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_spaces(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_people(uuid, integer, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_role_assignments(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_network(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_networks(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.propose_affiliation(uuid, text, uuid, text, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_affiliation(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_affiliation(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_affiliations(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_tag(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_tags(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.assign_tag(uuid, text, uuid, uuid, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_tag(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_records(uuid, uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_channel_choice(uuid, text, uuid, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_channel_choices(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_account(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_account_status(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_guardian_authorities(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_guardian_authority(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.suspend_organization_access(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.restore_organization_access(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_guardian_authority(uuid, text, uuid, uuid, uuid, uuid, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.upsert_person_operation_profile(uuid, text, uuid, uuid, uuid, uuid, text, date, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_person_operation_profiles(uuid, uuid, integer, uuid) TO becomuna_app;
