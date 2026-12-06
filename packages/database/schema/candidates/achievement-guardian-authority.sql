-- Explicit record-purpose extension; existing attendance/learning/gradebook flags
-- do not automatically disclose report cards or credentials.
CREATE OR REPLACE FUNCTION becomuna_auth.establish_guardian_authority(p_session uuid, p_digest text, p_authority uuid, p_organization uuid, p_guardian uuid, p_dependent uuid, p_scope jsonb)
 RETURNS TABLE(authority_id uuid, guardian_id uuid, dependent_id uuid, scope jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR p_scope IS NULL OR p_guardian IS NULL OR p_dependent IS NULL
     OR p_guardian = p_dependent THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(p_scope) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_scope) AS permission(key, value)
    WHERE permission.key NOT IN (
      'attendance', 'conference', 'custody', 'enrollment', 'gradebook',
      'health', 'instruction', 'learning', 'purchase', 'support', 'academic_records', 'credentials'
    ) OR jsonb_typeof(permission.value) IS DISTINCT FROM 'boolean'
  ) THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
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
  -- Serialize identical authority IDs before checking the replay payload.
  PERFORM pg_advisory_xact_lock(hashtextextended('guardian-authority:' || p_authority::text, 0));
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
END $function$;

CREATE FUNCTION becomuna_auth.can_guardian_read_achievement(
  p_subject uuid,p_operation uuid,p_purpose text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce(
    p_subject IS NOT NULL AND p_operation IS NOT NULL
    AND p_subject<>becomuna_auth.actor()
    AND p_purpose IN ('academic_records','credentials')
    AND EXISTS (
      SELECT 1 FROM public.guardian_authorities ga
      WHERE ga.guardian_id=becomuna_auth.actor() AND ga.dependent_id=p_subject
        AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
        AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
        AND ga.scope @> jsonb_build_object(p_purpose,true)
    )
    AND EXISTS (
      SELECT 1 FROM public.role_assignments ra
      JOIN public.roles r ON r.id=ra.role_id AND r.code='guardian'
      JOIN public.role_permissions rp ON rp.role_id=r.id
      JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='guardian_relationship'
      WHERE ra.person_id=becomuna_auth.actor()
        AND ra.revoked_at IS NULL AND ra.valid_from<=transaction_timestamp()
        AND (ra.valid_to IS NULL OR ra.valid_to>transaction_timestamp())
        AND becomuna_auth.scope_matches(ra.scope_id,p_operation,NULL,NULL)
    ),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.can_guardian_read_achievement(uuid,uuid,text) FROM PUBLIC;
-- Only the restricted record projections and notification commands call this helper.
