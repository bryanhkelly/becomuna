-- The sites a person runs, across every organization they administer.
--
-- Site settings and site creation need a way in that does not depend on the
-- workspace the person last chose: /site/settings opens the settings of a
-- site they run, and /site/new returns them to a launch they have not
-- finished instead of starting another site. Each site is listed with the
-- operation it runs in, its open launch if it has one, and whether a launch
-- of it was ever completed. Sites with an open launch come first, then sites
-- never launched, then the rest; the most recently started first.
--
-- Read only. The signed-in person must act for themselves; the list holds
-- only sites in organizations where they hold a role, and only those their
-- roles let them manage.

CREATE FUNCTION becomuna_auth.my_sites(p_session uuid, p_digest text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record; v_sites jsonb;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  WITH organizations_held AS (
    SELECT DISTINCT coalesce(er.organization_id, held_site.owner_id, held_operation.operator_id) AS organization_id
    FROM role_assignments ra
    JOIN entity_refs er ON er.id=ra.scope_id
    LEFT JOIN sites held_site ON held_site.id=er.site_id
    LEFT JOIN operations held_operation ON held_operation.id=er.operation_id
    WHERE ra.person_id=v_self.person_id AND ra.revoked_at IS NULL
      AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
  ), listed AS (
    SELECT s.id, s.name, s.status, s.owner_id, o.name AS organization_name,
      (SELECT l.operation_id FROM operation_sites l JOIN operations op ON op.id=l.operation_id
        WHERE l.site_id=s.id AND op.operator_id=s.owner_id
          AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())
        ORDER BY l.valid_from DESC, l.id DESC LIMIT 1) AS operation_id,
      (SELECT w.id FROM launch_workflows w
        WHERE w.site_id=s.id AND w.owner_id=s.owner_id AND w.state IN ('draft','in_progress')
        ORDER BY w.created_at DESC, w.id DESC LIMIT 1) AS open_launch_id,
      EXISTS (SELECT 1 FROM launch_workflows w
        WHERE w.site_id=s.id AND w.owner_id=s.owner_id AND w.state='completed') AS launch_completed,
      (SELECT max(w.created_at) FROM launch_workflows w WHERE w.site_id=s.id) AS launched_at,
      s.created_at
    FROM sites s
    JOIN organizations o ON o.id=s.owner_id
    JOIN entity_refs ref ON ref.site_id=s.id AND ref.kind='site'
    WHERE s.owner_id IN (SELECT organization_id FROM organizations_held)
      AND s.status IN ('draft','active')
      AND becomuna_auth.actor_covers(ref.id,'manage_organization')
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'siteId',l.id,'siteName',l.name,'status',l.status,
      'organizationId',l.owner_id,'organizationName',l.organization_name,
      'operationId',l.operation_id,'openLaunchId',l.open_launch_id,
      'launchCompleted',l.launch_completed)
    ORDER BY (l.open_launch_id IS NULL), l.launch_completed,
      coalesce(l.launched_at,l.created_at) DESC, l.id), '[]'::jsonb)
  INTO v_sites
  FROM (SELECT * FROM listed LIMIT 200) l;
  RETURN v_sites;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.my_sites(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_sites(uuid,text) TO becomuna_app;
