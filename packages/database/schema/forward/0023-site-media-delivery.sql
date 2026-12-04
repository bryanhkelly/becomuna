-- Resolve only activated images belonging to an authorized website snapshot.
-- The private helper is not executable by the application role.
CREATE FUNCTION becomuna_auth.site_revision_media(p_revision uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'source', m.source, 'purpose', m.purpose, 'assetId', f.id,
    'organizationId', f.organization_id, 'contentType', f.content_type,
    'size', f.byte_size, 'sha256', f.sha256
  ) ORDER BY m.source,m.purpose,f.id),'[]'::jsonb)
  FROM website_revisions r
  JOIN websites w ON w.id=r.website_id
  JOIN brand_versions bv ON bv.id=r.brand_version_id
  JOIN brands b ON b.id=bv.brand_id AND b.owner_id=w.owner_id
  JOIN LATERAL (
    SELECT 'brand'::text AS source, ba.purpose, ba.asset_id
    FROM brand_assets ba WHERE ba.brand_version_id=r.brand_version_id
    UNION ALL
    SELECT 'website'::text, wa.purpose, wa.asset_id
    FROM website_revision_assets wa WHERE wa.website_revision_id=r.id
  ) m ON true
  JOIN assets a ON a.id=m.asset_id AND a.owner_id=w.owner_id
  JOIN file_upload_intents f ON f.activated_asset_id=a.id AND f.id=a.id
    AND f.organization_id=a.owner_id AND f.sha256=a.digest
    AND f.content_type=a.mime_type AND f.state='verified'
    AND f.activated_at IS NOT NULL AND f.recipient_id IS NULL
    AND f.assignment_revision_id IS NULL
  WHERE r.id=p_revision
    AND f.content_type IN ('image/png','image/jpeg','image/webp','image/gif','image/avif')
$$;

CREATE FUNCTION becomuna_auth.ws06_resolve_website_preview_with_media(p_token_digest text)
RETURNS TABLE(grant_id uuid, website_id uuid, revision_id uuid, revision integer,
  content jsonb, template_contract jsonb, brand_tokens jsonb, expires_at timestamptz,
  media jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p.*,becomuna_auth.site_revision_media(p.revision_id)
  FROM becomuna_auth.ws06_resolve_website_preview(p_token_digest) p
$$;

CREATE FUNCTION becomuna_auth.ws06_resolve_public_website_with_media(p_hostname text)
RETURNS TABLE(website_id uuid, publication_id uuid, revision_id uuid, revision integer,
  content jsonb, template_contract jsonb, brand_tokens jsonb, published_at timestamptz,
  media jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p.*,becomuna_auth.site_revision_media(p.revision_id)
  FROM becomuna_auth.ws06_resolve_public_website(p_hostname) p
$$;

REVOKE ALL ON FUNCTION becomuna_auth.site_revision_media(uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_resolve_website_preview_with_media(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_resolve_public_website_with_media(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_resolve_website_preview_with_media(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_resolve_public_website_with_media(text) TO becomuna_app;
