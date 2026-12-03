-- Workspace scope for one class. The actor remains the authenticated person.
-- A row exists only when class_access already admits that actor as teacher or learner.
CREATE OR REPLACE FUNCTION becomuna_auth.class_scope(p_class uuid)
RETURNS TABLE (
  class_id uuid,
  organization_id uuid,
  operation_id uuid,
  as_teacher boolean,
  as_learner boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT access.class_id, operation.operator_id, deployment.operation_id,
         access.as_teacher, access.as_learner
  FROM becomuna_auth.class_access(p_class) AS access
  JOIN classes AS class_row ON class_row.id = access.class_id
  JOIN deployments AS deployment ON deployment.id = class_row.deployment_id
  JOIN operations AS operation ON operation.id = deployment.operation_id
$$;

REVOKE ALL ON FUNCTION becomuna_auth.class_scope(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_scope(uuid) TO becomuna_app;
