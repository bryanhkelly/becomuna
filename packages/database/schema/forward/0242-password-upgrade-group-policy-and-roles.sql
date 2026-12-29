-- Older passwords move to the current setting, a class can have a study group
-- participation policy, and staff roles hold the permissions meant for them.
--
-- 1. The API checks a password itself, so only it can store the same password
--    under a stronger setting, at the next sign-in.
-- 2. A child joins a study group only with a guardian's consent under a
--    participation policy, but nothing could create one, so no child could
--    join. An organization manager now publishes one for a class, and the
--    class's study groups use it, including groups started later.
-- 3. Teachers could not run a class session or a study group, and registrars
--    could not record attendance, conferences or academic records, wherever the
--    role was first assigned after the migration that gave out the permission.
--
-- The API goes first: it signs people in with or without this migration.

-- Replaces a stored password hash only while it is still the one just
-- verified and still uses the earlier setting. It is the same password, so
-- sessions stay open and its expiry does not move.
CREATE FUNCTION becomuna_auth.upgrade_native_access_hash(
  p_email text, p_verified_hash text, p_new_hash text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_verified_hash IS NULL OR p_verified_hash NOT LIKE 'scrypt$16384$8$1$%'
     OR p_new_hash IS NULL
     OR p_new_hash !~ '^scrypt\$16384\$8\$5\$[A-Za-z0-9_-]{32}\$[A-Za-z0-9_-]{86}$' THEN
    RAISE EXCEPTION 'password upgrade is not valid' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.native_access_credentials
     SET credential_hash = p_new_hash, updated_at = clock_timestamp()
   WHERE email = lower(btrim(p_email)) AND disabled_at IS NULL
     AND credential_hash = p_verified_hash;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.upgrade_native_access_hash(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.upgrade_native_access_hash(text,text,text) TO becomuna_app;

-- An organization manager publishes a class's participation policy. They need
-- not teach the class: teachers start groups, and the organization decides what
-- guardians agree to. Active groups without a policy take it up at once. A
-- group that already has one keeps it, because its guardians agreed to that one.
CREATE FUNCTION becomuna_auth.publish_study_group_participation_policy(
  p_session uuid, p_digest text, p_class uuid, p_policy uuid, p_version text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  operation uuid; controller uuid; class_scope uuid; prior consent_scopes%ROWTYPE;
  wanted text := btrim(p_version); class_state text;
BEGIN
  SELECT o.id, o.operator_id, c.state INTO operation, controller, class_state
    FROM classes c JOIN deployments d ON d.id = c.deployment_id
    JOIN operations o ON o.id = d.operation_id
   WHERE c.id = p_class AND o.status = 'active';
  IF controller IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(controller, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(operation);
  IF p_policy IS NULL OR wanted IS NULL OR length(wanted) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'participation policy is not valid' USING ERRCODE='check_violation';
  END IF;
  -- One at a time for a class, and never while a group is being started.
  PERFORM pg_advisory_xact_lock(hashtextextended('study-group-policy:' || p_class::text, 0));
  INSERT INTO entity_refs(id, class_id, kind) VALUES (gen_random_uuid(), p_class, 'class')
    ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT id INTO STRICT class_scope FROM entity_refs WHERE class_id = p_class;
  SELECT * INTO prior FROM consent_scopes WHERE id = p_policy;
  IF FOUND THEN
    IF prior.controller_id = controller AND prior.scope_id = class_scope
       AND prior.purpose = 'study_group_participation' AND prior.policy_version = wanted THEN
      RETURN prior.id;
    END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  IF class_state NOT IN ('planned', 'active') THEN
    RAISE EXCEPTION 'class is closed' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM consent_scopes WHERE scope_id = class_scope
      AND purpose = 'study_group_participation' AND lower(policy_version) = lower(wanted)
  ) THEN
    RAISE EXCEPTION 'participation policy already exists' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO consent_scopes(id, created_at, controller_id, scope_id, purpose, policy_version)
  VALUES (p_policy, clock_timestamp(), controller, class_scope, 'study_group_participation', wanted);
  UPDATE study_groups SET guardian_consent_scope_id = p_policy
   WHERE class_id = p_class AND state = 'active' AND guardian_consent_scope_id IS NULL;
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (gen_random_uuid(), 'study_group_policy_published', 'consent_scope', p_policy, clock_timestamp(),
    jsonb_build_object('actorId', actor_id, 'classId', p_class, 'policyVersion', wanted));
  RETURN p_policy;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_study_group_participation_policy(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_study_group_participation_policy(uuid,text,uuid,uuid,text) TO becomuna_app;

-- A new group starts under its class's latest policy, however it is created.
CREATE FUNCTION becomuna_auth.apply_class_participation_policy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.guardian_consent_scope_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('study-group-policy:' || NEW.class_id::text, 0));
    SELECT policy.id INTO NEW.guardian_consent_scope_id
      FROM consent_scopes policy
      JOIN entity_refs ref ON ref.id = policy.scope_id AND ref.class_id = NEW.class_id
      JOIN classes c ON c.id = NEW.class_id
      JOIN deployments d ON d.id = c.deployment_id
      JOIN operations o ON o.id = d.operation_id AND o.operator_id = policy.controller_id
     WHERE policy.purpose = 'study_group_participation'
       AND (policy.recipient_id IS NULL OR policy.recipient_id = o.operator_id)
     ORDER BY policy.created_at DESC, policy.id DESC LIMIT 1;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.apply_class_participation_policy() FROM PUBLIC;
CREATE TRIGGER study_groups_class_policy BEFORE INSERT ON public.study_groups
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.apply_class_participation_policy();

-- 3. Roles and their permissions --------------------------------------------
-- A role is created when somebody is first given it, but several migrations
-- gave permissions only to the roles that existed when they ran. staff_role now
-- names every permission of a role, so the order no longer matters. The
-- safeguarding, health and support permissions stay with the separate roles
-- 0230 made for them, and are not returned to registrars here.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_supervision');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_devices');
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
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_conference');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_attendance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_attendance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'issue_academic_record');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_academic_record');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_devices');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_presence');
    RETURN role_id;
  END IF;
  -- Safeguarding, health and support records open only to people given one of
  -- these, for the whole organization or one program. Each finds learners in
  -- the directory.
  IF p_code IN ('safeguarding_team', 'health_staff', 'support_coordinator') THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role(p_code, CASE p_code
      WHEN 'safeguarding_team' THEN 'Safeguarding team'
      WHEN 'health_staff' THEN 'Health staff'
      ELSE 'Support coordinator' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(CASE p_code
      WHEN 'safeguarding_team' THEN ARRAY['read_directory', 'read_custody_status', 'read_safeguarding', 'write_safeguarding']
      WHEN 'health_staff' THEN ARRAY['read_directory', 'read_student_health', 'write_student_health']
      ELSE ARRAY['read_directory', 'read_student_support', 'write_student_support'] END) permission;
    RETURN role_id;
  END IF;
  -- Billing, purchases, sales and payouts, for the organization or one program.
  IF p_code = 'finance' THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('finance', 'Finance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_finance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_finance');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('teacher', 'Teacher');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_gradebook');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_gradebook');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_submission');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'record_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_conference');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_event');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_delivery');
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
END $function$;

-- The roles that already exist.
SELECT becomuna_auth.ensure_role_permission(role.id, wanted.permission)
FROM (VALUES
  ('teacher', 'manage_delivery'), ('teacher', 'write_conference'), ('teacher', 'write_event'),
  ('teacher', 'record_completion'),
  ('registrar', 'write_conference'), ('registrar', 'write_attendance'), ('registrar', 'read_attendance'),
  ('registrar', 'issue_academic_record'), ('registrar', 'read_academic_record'),
  ('room_facilitator', 'write_presence'),
  ('organization_administrator', 'manage_devices'), ('site_leader', 'manage_devices')
) AS wanted(role, permission)
JOIN public.roles role ON role.code = wanted.role;

-- Finance permissions were checked everywhere and could be given to nobody.
-- A manager of the whole organization gives the role as they give the safety
-- roles: to an adult, with a record of who gave it.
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
  actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_assignment IS NULL OR p_role_code NOT IN (
    'teacher', 'registrar', 'organization_administrator', 'partner_administrator',
    'room_facilitator', 'site_leader', 'learner', 'guardian',
    'credential_author','credential_approver','credential_issuer','credential_revoker',
    'safeguarding_team','health_staff','support_coordinator','finance'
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
    -- These open other people's most private records, or money: never to a
    -- minor, and who gave the role is kept.
    IF p_role_code IN ('safeguarding_team', 'health_staff', 'support_coordinator', 'finance') THEN
      IF EXISTS (SELECT 1 FROM person_operation_profiles pp
        WHERE pp.person_id = p_person AND pp.birth_date > current_date - interval '18 years') THEN
        RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
      END IF;
      INSERT INTO audit_events(id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
      VALUES (gen_random_uuid(), actor_id, scope_ref, 'role_assigned', 'role_assignment', p_assignment, clock_timestamp(),
        jsonb_build_object('personId', p_person, 'roleCode', p_role_code), p_session);
    END IF;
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
