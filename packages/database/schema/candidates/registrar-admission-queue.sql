-- Restricted registrar admission queue candidate; allocate through WS-00.
-- A deployment-level application is not a site-level or Class-level record.
-- Only operation-covering write_enrollment authority may enumerate applicants.
CREATE FUNCTION becomuna_auth.registrar_admission_queue(
  p_operation uuid, p_deployment uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  application_id uuid, deployment_id uuid, deployment_name text,
  person_id uuid, given_name text, family_name text,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz, decision_reason text,
  offer_id uuid, offer_state text, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, dep.id, dep.name, a.person_id, person.given_name,
         person.family_name, a.state, a.submitted_at,
         decision.decision, decision.decided_at, decision.reason,
         offer.id, offer.state, offer.expires_at
  FROM public.applications a
  JOIN public.deployments dep ON dep.id = a.deployment_id
  JOIN public.operations op ON op.id = dep.operation_id
  JOIN public.persons person ON person.id = a.person_id
  JOIN public.entity_refs scope ON scope.kind = 'operation'
    AND scope.operation_id = op.id
  LEFT JOIN LATERAL (
    SELECT d.id, d.decision, d.decided_at, d.reason
    FROM public.admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM public.admission_offers o
    WHERE o.decision_id = decision.id AND decision.decision = 'admit'
    ORDER BY o.created_at DESC, o.id DESC LIMIT 1
  ) offer ON true
  WHERE op.id = p_operation AND op.status = 'active'
    AND (p_deployment IS NULL OR dep.id = p_deployment)
    AND (p_after IS NULL OR a.id > p_after)
    AND becomuna_auth.actor() IS NOT NULL
    AND becomuna_auth.actor_covers(scope.id, 'write_enrollment')
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.registrar_admission_queue(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.registrar_admission_queue(uuid,uuid,integer,uuid) TO becomuna_app;
