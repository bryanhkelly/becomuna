-- Self-service role discovery precedes workspace selection.
-- No directory or management permission is conferred by a pending assignment.
CREATE FUNCTION becomuna_auth.list_my_pending_role_assignments(
  p_session uuid, p_digest text, p_limit integer, p_after uuid
) RETURNS TABLE(
  assignment_id uuid, role_code text, role_name text,
  organization_id uuid, organization_name text,
  scope_kind text, scope_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  RETURN QUERY
    SELECT ra.id,r.code,r.name,o.id,o.name,er.kind,
      COALESCE(er.organization_id,er.operation_id,er.site_id,er.network_id,er.class_id)
    FROM role_assignments ra
    JOIN roles r ON r.id=ra.role_id
    JOIN entity_refs er ON er.id=ra.scope_id
    JOIN organizations o ON o.id=becomuna_auth.organization_of_ref(er.id)
    WHERE ra.person_id=actor_id
      AND ra.valid_from='infinity'::timestamptz
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND o.status='active'
      AND er.kind IN ('organization','operation','site','network','class')
      AND (p_after IS NULL OR ra.id>p_after)
    ORDER BY ra.id
    LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_my_pending_role_assignments(uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_pending_role_assignments(uuid,text,integer,uuid) TO becomuna_app;
