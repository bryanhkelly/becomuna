-- 0177: the site website studio read (WS-06).
-- An authorized site editor reads the site's websites and each website's
-- revisions, newest first, with the template version, brand version and
-- tokens, content and publication state, so the six-step studio reopens a
-- saved draft and lists saved revisions without typing a reference. Adds
-- functions only; no existing command or read changes.

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_site_websites(
  p_organization uuid, p_operation uuid, p_site uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(
  id uuid, name text, status text, created_at timestamptz,
  latest_revision integer, published_revision integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  RETURN QUERY
  SELECT w.id,w.name,w.status,w.created_at,
    (SELECT max(r.revision) FROM website_revisions r WHERE r.website_id=w.id),
    (SELECT r.revision FROM website_publications p
       JOIN website_revisions r ON r.id=p.website_revision_id
      WHERE p.website_id=w.id AND p.withdrawn_at IS NULL
      ORDER BY p.published_at DESC LIMIT 1)
  FROM websites w JOIN website_bindings b ON b.website_id=w.id
  WHERE w.owner_id=p_organization AND b.entity_id=target
    AND (p_after IS NULL OR w.id>p_after)
  ORDER BY w.id
  LIMIT least(greatest(p_limit,1),100);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_website_revisions(
  p_organization uuid, p_operation uuid, p_site uuid, p_website uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(
  id uuid, revision integer, state text, created_at timestamptz,
  template_version_id uuid, brand_version_id uuid, brand_tokens jsonb,
  content jsonb, published boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; before_revision integer;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  IF p_after IS NOT NULL THEN
    SELECT r.revision INTO before_revision FROM website_revisions r
    WHERE r.id=p_after AND r.website_id=p_website;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'invalid revision cursor' USING ERRCODE='22023';
    END IF;
  END IF;
  RETURN QUERY
  SELECT r.id,r.revision,r.state,r.created_at,r.template_version_id,
    r.brand_version_id,bv.tokens,r.content,
    EXISTS (
      SELECT 1 FROM website_publications p
      WHERE p.website_revision_id=r.id AND p.withdrawn_at IS NULL
    )
  FROM website_revisions r
  JOIN brand_versions bv ON bv.id=r.brand_version_id
  WHERE r.website_id=p_website
    AND (before_revision IS NULL OR r.revision<before_revision)
  ORDER BY r.revision DESC
  LIMIT least(greatest(p_limit,1),100);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_site_websites(uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_website_revisions(uuid,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_site_websites(uuid,uuid,uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_website_revisions(uuid,uuid,uuid,uuid,integer,uuid) TO becomuna_app;
