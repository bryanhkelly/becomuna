-- Workspace site scope: distinguish site-scoped roles from operation roles
-- placed at an operation's sites.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/workspace-site-scope.sql
-- Workspace site scope: actor_workspaces() places an operation-scoped role at
-- the operation's sites for display, which made an operation-wide role at a
-- one-site operation indistinguishable from a role assigned to that site.
-- site_scoped reports whether the role assignment itself is scoped to the
-- site, so the API infers a workspace site only for site-confined authority.
DROP FUNCTION IF EXISTS becomuna_auth.actor_workspaces();

CREATE FUNCTION becomuna_auth.actor_workspaces()
RETURNS TABLE (
  organization_id uuid,
  organization_name text,
  operation_id uuid,
  operation_name text,
  site_id uuid,
  site_name text,
  role_code text,
  permission_code text,
  site_scoped boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH assigned AS (
    SELECT r.code AS role_code, perm.code AS permission_code, s.organization_id, s.site_id,
           s.operation_id, s.class_id, s.deployment_id
    FROM role_assignments ra
    JOIN roles r ON r.id = ra.role_id
    JOIN role_permissions rp ON rp.role_id = r.id
    JOIN permissions perm ON perm.id = rp.permission_id
    JOIN entity_refs s ON s.id = ra.scope_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ),
  resolved AS (
    SELECT assigned.role_code, assigned.permission_code,
      COALESCE(
        assigned.organization_id,
        direct_operation.operator_id,
        deployment_operation.operator_id,
        class_operation.operator_id,
        scope_site.owner_id
      ) AS organization_id,
      COALESCE(assigned.operation_id, deployment.operation_id, class_deployment.operation_id) AS operation_id,
      assigned.site_id
    FROM assigned
    LEFT JOIN operations direct_operation ON direct_operation.id = assigned.operation_id
    LEFT JOIN sites scope_site ON scope_site.id = assigned.site_id
    LEFT JOIN deployments deployment ON deployment.id = assigned.deployment_id
    LEFT JOIN operations deployment_operation ON deployment_operation.id = deployment.operation_id
    LEFT JOIN classes class_row ON class_row.id = assigned.class_id
    LEFT JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
    LEFT JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
  )
  SELECT org.id, org.name, operation_row.id, operation_row.name, site.id, site.name,
         resolved.role_code, resolved.permission_code,
         resolved.site_id IS NOT NULL
  FROM resolved
  JOIN organizations org ON org.id = resolved.organization_id
  LEFT JOIN operations operation_row ON operation_row.id = resolved.operation_id
  LEFT JOIN operation_sites placement
    ON resolved.site_id IS NULL
   AND placement.operation_id = resolved.operation_id
   AND placement.valid_from <= now()
   AND (placement.valid_to IS NULL OR placement.valid_to > now())
  LEFT JOIN sites site ON site.id = COALESCE(resolved.site_id, placement.site_id)
  ORDER BY org.name, operation_row.name NULLS LAST, site.name NULLS LAST,
           resolved.role_code, resolved.permission_code
$$;

REVOKE ALL ON FUNCTION becomuna_auth.actor_workspaces() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_workspaces() TO becomuna_app;
