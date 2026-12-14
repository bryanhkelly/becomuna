-- WS-API-RECONCILIATION generalized site readback and lifecycle operations.
-- Uses the canonical sites, operation_sites, role_assignments, deployments,
-- institution_lifecycle_events, domain_events, and audit_events records.
-- No new entity, status model, or application table is introduced.

CREATE OR REPLACE FUNCTION becomuna_auth.get_site(
  p_organization uuid,
  p_site uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  operation_id uuid,
  name text,
  kind text,
  timezone text,
  status text,
  entity_ref_id uuid,
  revision integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT site.id, site.owner_id, link.operation_id, site.name, site.kind,
         site.timezone, site.status, ref.id, head.revision
  FROM sites site
  JOIN entity_refs ref ON ref.site_id = site.id AND ref.kind = 'site'
  JOIN LATERAL (
    SELECT operation_site.operation_id
    FROM operation_sites operation_site
    WHERE operation_site.site_id = site.id AND operation_site.valid_to IS NULL
    ORDER BY operation_site.valid_from DESC, operation_site.operation_id
    LIMIT 1
  ) link ON true
  JOIN LATERAL (
    SELECT lifecycle.revision
    FROM institution_lifecycle_events lifecycle
    WHERE lifecycle.site_id = site.id
    ORDER BY lifecycle.revision DESC
    LIMIT 1
  ) head ON true
  WHERE site.id = p_site
    AND site.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transition_site(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_site uuid,
  p_event uuid,
  p_expected_revision integer,
  p_action text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  operation_id uuid,
  name text,
  kind text,
  timezone text,
  status text,
  entity_ref_id uuid,
  revision integer
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  site_row sites%ROWTYPE;
  prior domain_events%ROWTYPE;
  current_revision integer;
  next_status text;
  payload jsonb;
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_event IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 1
     OR p_action IS NULL OR p_action NOT IN ('close', 'reopen') THEN
    RAISE EXCEPTION 'invalid site transition' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO site_row
  FROM sites site
  WHERE site.id = p_site AND site.owner_id = p_organization
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site unavailable' USING ERRCODE = '42501';
  END IF;

  payload := jsonb_build_object(
    'actorId', actor_id,
    'organizationId', p_organization,
    'expectedRevision', p_expected_revision,
    'action', p_action
  );
  SELECT * INTO prior FROM domain_events event WHERE event.id = p_event;
  IF FOUND THEN
    IF prior.aggregate_type = 'site'
       AND prior.aggregate_id = p_site
       AND prior.event_kind = 'site.' || p_action
       AND prior.payload = payload THEN
      RETURN QUERY SELECT * FROM becomuna_auth.get_site(p_organization, p_site);
      RETURN;
    END IF;
    RAISE EXCEPTION 'site transition replay conflict' USING ERRCODE = '23505';
  END IF;

  SELECT lifecycle.revision INTO current_revision
  FROM institution_lifecycle_events lifecycle
  WHERE lifecycle.site_id = p_site
  ORDER BY lifecycle.revision DESC
  LIMIT 1;
  IF current_revision IS NULL OR current_revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'site revision conflict' USING ERRCODE = '40001';
  END IF;

  IF p_action = 'close' THEN
    IF site_row.status = 'closed' THEN
      RAISE EXCEPTION 'site is already closed' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM role_assignments assignment
      JOIN entity_refs scope ON scope.id = assignment.scope_id
      JOIN roles role_row ON role_row.id = assignment.role_id
      WHERE scope.kind = 'site'
        AND scope.site_id = p_site
        AND role_row.code NOT IN ('learner', 'guardian')
        AND assignment.revoked_at IS NULL
        AND assignment.valid_from <= now()
        AND (assignment.valid_to IS NULL OR assignment.valid_to > now())
    ) OR EXISTS (
      SELECT 1
      FROM deployment_sites deployment_site
      JOIN deployments deployment ON deployment.id = deployment_site.deployment_id
      WHERE deployment_site.site_id = p_site
        AND deployment.state IN ('planned', 'active')
    ) THEN
      RAISE EXCEPTION 'site has active staff or open learning' USING ERRCODE = '23514';
    END IF;
    next_status := 'closed';
  ELSE
    IF site_row.status <> 'closed' OR NOT EXISTS (
      SELECT 1 FROM organizations organization
      WHERE organization.id = p_organization AND organization.status = 'active'
    ) THEN
      RAISE EXCEPTION 'site cannot be reopened' USING ERRCODE = '23514';
    END IF;
    next_status := 'active';
  END IF;

  UPDATE sites site SET status = next_status WHERE site.id = p_site;
  INSERT INTO domain_events (
    id, scope_id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  )
  SELECT p_event, ref.id, 'site.' || p_action, 'site', p_site, clock_timestamp(), payload
  FROM entity_refs ref
  WHERE ref.site_id = p_site AND ref.kind = 'site';
  INSERT INTO audit_events (
    id, actor_id, scope_id, action, object_type, object_id,
    occurred_at, details, auth_session_id
  )
  SELECT gen_random_uuid(), actor_id, ref.id, 'site.' || p_action,
         'site', p_site, clock_timestamp(),
         jsonb_build_object(
           'organizationId', p_organization,
           'priorStatus', site_row.status,
           'status', next_status,
           'commandId', p_event
         ),
         p_session
  FROM entity_refs ref
  WHERE ref.site_id = p_site AND ref.kind = 'site';

  RETURN QUERY SELECT * FROM becomuna_auth.get_site(p_organization, p_site);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.get_site(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.transition_site(uuid, text, uuid, uuid, uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_site(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.transition_site(uuid, text, uuid, uuid, uuid, integer, text) TO becomuna_app;
