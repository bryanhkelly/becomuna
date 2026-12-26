-- Launch approval read corrections.
--
-- A site-scoped manager of a site may read that site's launch approval.
-- The approver queue is ordered oldest-first before the limit is applied.
-- Signatures stay the same. This changes how existing reads behave.

CREATE OR REPLACE FUNCTION becomuna_auth.get_site_launch_approval(
  p_organization uuid, p_site uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE result jsonb; site_ref uuid;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = p_site AND s.owner_id = p_organization) THEN
    RAISE EXCEPTION 'site not found' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT r.id INTO site_ref FROM entity_refs r WHERE r.kind = 'site' AND r.site_id = p_site;
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch')
    AND NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
    AND NOT becomuna_auth.actor_covers(site_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  result := becomuna_auth.site_launch_approval_json(p_site);
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_site_launch_approvals(
  p_state text, p_limit integer
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE wanted text := coalesce(p_state, 'pending'); capped integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF wanted NOT IN ('pending', 'approved', 'declined', 'all') THEN
    RAISE EXCEPTION 'invalid launch approval state' USING ERRCODE = '22023';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(item ORDER BY (item->>'requestedAt') ASC NULLS LAST, item->>'siteId')
    FROM (
      SELECT queued.item
      FROM (
        SELECT becomuna_auth.site_launch_approval_json(s.id) AS item
        FROM sites s
        WHERE EXISTS (
          SELECT 1 FROM qualification_applications a
          JOIN qualification_versions v ON v.id = a.version_id
          JOIN qualification_definitions d ON d.id = v.definition_id
          JOIN entity_refs r ON r.id = a.subject_id AND r.kind = 'site'
          WHERE r.site_id = s.id AND d.code = 'site-launch' AND d.owner_id = s.owner_id
            AND a.applicant_id = s.owner_id
            AND a.state IN ('submitted', 'in_review', 'decided')
        )
      ) queued
      WHERE wanted = 'all' OR queued.item->>'state' = wanted
        OR (wanted = 'declined' AND queued.item->>'state' = 'expired')
      ORDER BY (queued.item->>'requestedAt') ASC NULLS LAST, queued.item->>'siteId'
      LIMIT capped
    ) ordered
  ), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.get_site_launch_approval(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_site_launch_approvals(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_site_launch_approval(uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_site_launch_approvals(text,integer) TO becomuna_app;
