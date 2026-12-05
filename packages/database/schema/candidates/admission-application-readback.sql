-- Admission recovery candidate. Allocate through the serial migration owner.
-- Personal and current enrollment-authorized guardian readback only.
-- No reason/internal review notes, unrelated applicants, or inferred acceptance.
CREATE FUNCTION becomuna_auth.admission_application_readback(
  p_deployment uuid, p_person uuid, p_limit integer, p_after uuid
) RETURNS TABLE (
  application_id uuid, deployment_id uuid, person_id uuid,
  application_state text, submitted_at timestamptz,
  decision text, decided_at timestamptz,
  offer_id uuid, offer_state text, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.deployment_id, a.person_id, a.state, a.submitted_at,
         decision.decision, decision.decided_at,
         offer.id, offer.state, offer.expires_at
  FROM public.applications a
  LEFT JOIN LATERAL (
    SELECT d.id, d.decision, d.decided_at
    FROM public.admission_decisions d
    WHERE d.application_id = a.id
    ORDER BY d.decided_at DESC, d.id DESC
    LIMIT 1
  ) decision ON true
  LEFT JOIN LATERAL (
    SELECT o.id, o.state, o.expires_at
    FROM public.admission_offers o
    WHERE o.decision_id = decision.id
      AND decision.decision = 'admit'
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 1
  ) offer ON true
  WHERE a.deployment_id = p_deployment
    AND a.person_id = p_person
    AND (p_after IS NULL OR a.id > p_after)
    AND becomuna_auth.actor() IS NOT NULL
    AND (
      p_person = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM public.guardian_authorities g
        WHERE g.guardian_id = becomuna_auth.actor()
          AND g.dependent_id = p_person
          AND g.revoked_at IS NULL
          AND g.valid_from <= now()
          AND (g.valid_to IS NULL OR g.valid_to > now())
          AND g.scope @> '{"enrollment":true}'::jsonb
      )
    )
  ORDER BY a.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
$$;
REVOKE ALL ON FUNCTION becomuna_auth.admission_application_readback(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.admission_application_readback(uuid,uuid,integer,uuid) TO becomuna_app;
