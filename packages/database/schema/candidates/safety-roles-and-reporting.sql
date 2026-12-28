-- Safeguarding, health and support roles, and turning on safety reporting
-- (WS-PRODUCT-COHESION, product-owner directed, December 28). Unregistered
-- candidate: it holds no migration id until one is allocated on main.
--
-- 1. A manager gives a person one of three roles: safeguarding team, health
--    staff or support coordinator. Until now no role a manager could give
--    opened that work.
-- 2. A manager turns safety reporting on for a program once two people are on
--    its safeguarding team and someone qualified has reviewed its procedures,
--    or turns it off. Reports already received stay with the team.

-- 1. Roles -----------------------------------------------------------------
-- Every earlier branch is as the latest migration left it.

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
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'record_completion');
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
    'safeguarding_team','health_staff','support_coordinator'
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
    -- These open other people's most private records: never to a minor, and
    -- who gave the role is kept.
    IF p_role_code IN ('safeguarding_team', 'health_staff', 'support_coordinator') THEN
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

-- 2. Safety reporting for a program ----------------------------------------

CREATE TABLE public.safety_reporting_reviews (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid NOT NULL,
  enabled boolean NOT NULL,
  reviewer_name text,
  reviewer_role text,
  reviewed_on date,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL,
  CONSTRAINT safety_reporting_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT safety_reporting_reviews_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.operations(id),
  CONSTRAINT safety_reporting_reviews_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.persons(id),
  CONSTRAINT safety_reporting_reviews_review CHECK (NOT enabled OR (reviewer_name IS NOT NULL AND reviewer_role IS NOT NULL AND reviewed_on IS NOT NULL))
);
CREATE INDEX safety_reporting_reviews_current ON public.safety_reporting_reviews (operation_id, recorded_at);
CREATE INDEX ix_safety_reporting_reviews_recorded_by ON public.safety_reporting_reviews (recorded_by);
REVOKE ALL ON public.safety_reporting_reviews FROM PUBLIC, becomuna_app;

-- The organization's active programs, whether each takes reports, and how
-- many of its safeguarding team can sign in.
CREATE FUNCTION becomuna_auth.list_safety_reporting(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE(operation_id uuid, operation_name text, enabled boolean, team_size integer,
  reviewer_name text, reviewer_role text, reviewed_on date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  RETURN QUERY
  SELECT o.id, o.name, on_now.yes, (SELECT count(*)::integer FROM becomuna_auth.safeguarding_team(o.id)),
    r.reviewer_name, r.reviewer_role, r.reviewed_on
  FROM operations o
  CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM operation_capabilities cap WHERE cap.operation_id = o.id
    AND cap.capability_code = 'safeguarding_intake' AND cap.enabled) AS yes) on_now
  LEFT JOIN LATERAL (SELECT latest.* FROM (SELECT * FROM safety_reporting_reviews review
    WHERE review.operation_id = o.id ORDER BY review.recorded_at DESC, review.id DESC LIMIT 1) latest
    WHERE latest.enabled) r ON on_now.yes
  WHERE o.operator_id = p_organization AND o.status = 'active'
  ORDER BY o.name, o.id;
END $$;

CREATE FUNCTION becomuna_auth.set_safety_reporting(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_review uuid, p_enabled boolean,
  p_reviewer_name text, p_reviewer_role text, p_reviewed_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := nullif(btrim(p_reviewer_name), '');
  v_role text := nullif(btrim(p_reviewer_role), '');
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  -- One change at a time for a program.
  PERFORM 1 FROM operations WHERE id = p_operation AND operator_id = p_organization AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM safety_reporting_reviews WHERE id = p_review) THEN
    IF EXISTS (SELECT 1 FROM safety_reporting_reviews WHERE id = p_review AND operation_id = p_operation
      AND recorded_by = v_actor AND enabled = p_enabled AND reviewer_name IS NOT DISTINCT FROM v_name
      AND reviewer_role IS NOT DISTINCT FROM v_role AND reviewed_on IS NOT DISTINCT FROM p_reviewed_on) THEN
      RETURN p_review;
    END IF;
    RAISE EXCEPTION 'review replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_enabled IS NULL OR char_length(coalesce(v_name, '')) > 200 OR char_length(coalesce(v_role, '')) > 200
    OR (p_enabled AND (v_name IS NULL OR v_role IS NULL OR p_reviewed_on IS NULL OR p_reviewed_on > current_date
      OR (SELECT count(*) FROM becomuna_auth.safeguarding_team(p_operation)) < 2)) THEN
    RAISE EXCEPTION 'safety reporting needs a review and a safeguarding team' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO safety_reporting_reviews(id, operation_id, enabled, reviewer_name, reviewer_role, reviewed_on, recorded_by, recorded_at)
  VALUES (p_review, p_operation, p_enabled, v_name, v_role, p_reviewed_on, v_actor, clock_timestamp());
  INSERT INTO operation_capabilities(id, operation_id, capability_id, capability_code, enabled)
  SELECT gen_random_uuid(), p_operation, c.id, c.code, p_enabled FROM capabilities c WHERE c.code = 'safeguarding_intake'
  ON CONFLICT (operation_id, capability_id) DO UPDATE SET enabled = excluded.enabled;
  RETURN p_review;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_safety_reporting(uuid, text, uuid),
  becomuna_auth.set_safety_reporting(uuid, text, uuid, uuid, uuid, boolean, text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_safety_reporting(uuid, text, uuid),
  becomuna_auth.set_safety_reporting(uuid, text, uuid, uuid, uuid, boolean, text, text, date) TO becomuna_app;
