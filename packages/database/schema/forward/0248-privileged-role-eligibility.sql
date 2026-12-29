-- The safeguarding, health, support and finance roles need a birth date on
-- file here that shows the person is an adult. Until now only a person known
-- to be under 18 was refused, so someone with no birth date could be given one.
--
-- Never infer adult eligibility from the absence of a minor's birth date.
-- A positive, consistent birth date in the assigning organization is needed;
-- another organization's record cannot establish eligibility here. Conflicting
-- known birth dates fail closed. This is record-based eligibility, not an
-- assertion that an external identity document was independently verified.
CREATE FUNCTION becomuna_auth.privileged_role_adult_eligibility(
  p_person uuid, p_organization uuid
) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE
    WHEN bool_or(pp.birth_date > current_date - interval '18 years') THEN 'minor'
    WHEN count(DISTINCT pp.birth_date) = 1
      AND bool_or(o.operator_id = p_organization) THEN 'adult'
    ELSE 'unknown'
  END
  FROM public.person_operation_profiles pp
  JOIN public.operations o ON o.id = pp.operation_id
  WHERE pp.person_id = p_person AND pp.birth_date IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.privileged_role_adult_eligibility(uuid,uuid) FROM PUBLIC, becomuna_app;

-- Preserve the established command, replay semantics and audit event.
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
      IF NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
        RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
      END IF;
      IF becomuna_auth.privileged_role_adult_eligibility(p_person, p_organization) IS DISTINCT FROM 'adult' THEN
        RAISE EXCEPTION 'adult eligibility is not established' USING ERRCODE='check_violation';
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
