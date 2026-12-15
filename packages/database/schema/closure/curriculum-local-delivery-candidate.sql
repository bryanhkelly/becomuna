-- Separate commercial licensing from local instructional delivery; no new API.
-- Ordinary offerings keep their existing operating-authorization contract.
CREATE OR REPLACE FUNCTION becomuna_auth.deploy_offering(
  p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid, p_deployment uuid,
  p_authorization uuid, p_name text, p_starts timestamptz, p_ends timestamptz
) RETURNS TABLE (
  deployment_id uuid, deployment_state text, offering_version_id uuid,
  authorization_id uuid, authorization_state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row offering_versions%ROWTYPE;
  offering_row offerings%ROWTYPE;
  existing deployments%ROWTYPE;
  auth_row operating_authorizations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF btrim(p_name) = '' OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'deployment payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  -- Serialize against the existing commercial proposal's offering-version lock.
  SELECT * INTO version_row FROM offering_versions WHERE id = p_offering_version FOR UPDATE;
  SELECT * INTO offering_row FROM offerings WHERE id = version_row.offering_id;
  IF version_row.state <> 'published' OR offering_row.status <> 'available' THEN
    RAISE EXCEPTION 'offering is not published' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM distribution_agreements da
      WHERE da.offering_version_id=p_offering_version AND da.curriculum_proposed_by IS NOT NULL
        AND da.terms @> '{"kind":"curriculum_distribution_v1"}') THEN
    RAISE EXCEPTION 'curriculum license offering cannot be deployed as a delivery offering'
      USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO auth_row FROM operating_authorizations WHERE id = p_authorization FOR UPDATE;
  IF auth_row.id IS NULL OR auth_row.operation_id <> p_operation
     OR auth_row.state <> 'approved' OR auth_row.kind NOT IN ('program', 'institutional')
     OR auth_row.valid_from > now()
     OR (auth_row.valid_to IS NOT NULL AND auth_row.valid_to <= now()) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF auth_row.qualification_decision_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM qualification_decisions decision
    WHERE decision.id = auth_row.qualification_decision_id
      AND decision.is_current AND decision.decision = 'approved'
      AND (decision.valid_to IS NULL OR decision.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM deployments WHERE id = p_deployment;
  IF NOT FOUND THEN
    IF auth_row.deployment_id IS NOT NULL THEN
      RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at)
    VALUES (p_deployment, p_operation, p_offering_version, p_name, 'active', p_starts, p_ends);
    UPDATE operating_authorizations SET deployment_id = p_deployment WHERE id = auth_row.id;
  ELSIF existing.operation_id <> p_operation OR existing.offering_version_id <> p_offering_version
     OR existing.name <> p_name OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends
     OR auth_row.deployment_id IS DISTINCT FROM p_deployment THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_deployment, 'active'::text, p_offering_version, p_authorization, 'approved'::text;
END $$;
