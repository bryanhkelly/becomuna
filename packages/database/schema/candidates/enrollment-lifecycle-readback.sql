-- Enrollment lifecycle readback; allocate through the serial migration owner.
-- Append-only enrollment_lifecycle_events exposed to learners, guardians,
-- and enrollment staff. No cross-tenant or unrelated learner history.

CREATE FUNCTION becomuna_auth.enrollment_lifecycle_may_read(
  p_actor uuid, p_person uuid, p_operation uuid, p_deployment uuid, p_class uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT
    becomuna_auth.enrollment_actor_may_represent(
      p_actor, p_person, p_operation, p_deployment, p_class)
    OR becomuna_auth.has_role_permission(
      p_operation, p_deployment, p_class, 'write_enrollment')
    OR becomuna_auth.effective_grant(
      p_person, p_operation, p_deployment, p_class, 'read_enrollment');
$$;
REVOKE ALL ON FUNCTION becomuna_auth.enrollment_lifecycle_may_read(
  uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.class_enrollment_lifecycle_readback(
  p_class_enrollment uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  event_id uuid, revision integer, event_kind text, state text,
  credit_mode text, starts_at timestamptz, ends_at timestamptz,
  recorded_at timestamptz, actor_context_id uuid,
  previous_class_enrollment_id uuid, consent_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id, e.revision, e.event_kind, e.state, e.credit_mode,
         e.starts_at, e.ends_at, e.recorded_at, e.actor_context_id,
         e.previous_class_enrollment_id, e.consent_id
  FROM public.enrollment_lifecycle_events e
  JOIN public.class_enrollments ce ON ce.id = p_class_enrollment
  WHERE e.class_enrollment_id = p_class_enrollment
    AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.enrollment_lifecycle_may_read(
      becomuna_auth.actor(), ce.person_id, ce.operation_id, ce.deployment_id, ce.class_id)
    AND (p_after IS NULL OR e.id > p_after)
  ORDER BY e.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;

CREATE FUNCTION becomuna_auth.program_enrollment_lifecycle_readback(
  p_enrollment uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  event_id uuid, revision integer, event_kind text, state text,
  starts_at timestamptz, ends_at timestamptz,
  recorded_at timestamptz, actor_context_id uuid,
  previous_enrollment_id uuid, admission_offer_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id, e.revision, e.event_kind, e.state,
         e.starts_at, e.ends_at, e.recorded_at, e.actor_context_id,
         e.previous_enrollment_id, e.admission_offer_id
  FROM public.enrollment_lifecycle_events e
  JOIN public.enrollments en ON en.id = p_enrollment
  JOIN public.deployments d ON d.id = en.deployment_id
  WHERE e.enrollment_id = p_enrollment
    AND e.class_enrollment_id IS NULL
    AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.enrollment_lifecycle_may_read(
      becomuna_auth.actor(), en.person_id, d.operation_id, d.id, NULL)
    AND (p_after IS NULL OR e.id > p_after)
  ORDER BY e.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;

REVOKE ALL ON FUNCTION becomuna_auth.class_enrollment_lifecycle_readback(
  uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.program_enrollment_lifecycle_readback(
  uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_enrollment_lifecycle_readback(
  uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.program_enrollment_lifecycle_readback(
  uuid,integer,uuid) TO becomuna_app;