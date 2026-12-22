-- 0177: the site website studio read (WS-06).
-- An authorized site editor reads the site's websites and each website's
-- revisions, newest first, with the template version, brand version and
-- tokens, content and publication state, so the six-step studio reopens a
-- saved draft and lists saved revisions without typing a reference.
--
-- A site editor also saves the website's brand. Brands belong to the
-- organization, and publishing one required organization management, so a
-- site leader could create the website but not save its colors. The brand
-- command keeps that path for organization managers; an editor who manages
-- only the site may publish a new brand, or a new version of a brand that only
-- this site's websites use. A brand any other site's website uses stays with
-- the organization's managers. Nothing that was allowed is refused.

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

-- The brand command for an editor who manages the site but not the
-- organization. p_target is the site reference the caller already resolved
-- with ws06_launch_scope; this function is private to the command below.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_site_brand(
  p_session uuid, p_digest text, p_organization uuid, p_target uuid,
  p_brand uuid, p_version uuid, p_name text, p_tokens jsonb, p_parent uuid
) RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE brand brands%ROWTYPE; version brand_versions%ROWTYPE; scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF btrim(coalesce(p_name,''))='' OR coalesce(p_tokens,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'invalid brand' USING ERRCODE='23514';
  END IF;
  SELECT * INTO brand FROM brands b WHERE b.owner_id=p_organization AND b.name=btrim(p_name);
  IF FOUND THEN
    IF EXISTS (
      SELECT 1 FROM brand_versions bv
      JOIN website_revisions r ON r.brand_version_id=bv.id
      WHERE bv.brand_id=brand.id
        AND NOT EXISTS (
          SELECT 1 FROM website_bindings wb
          WHERE wb.website_id=r.website_id AND wb.entity_id=p_target
        )
    ) THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE='42501';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM brands b WHERE b.id=p_brand) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    INSERT INTO brands(id,owner_id,name) VALUES(p_brand,p_organization,btrim(p_name)) RETURNING * INTO brand;
  END IF;
  SELECT * INTO version FROM brand_versions bv WHERE bv.id=p_version;
  IF FOUND THEN
    IF version.brand_id IS DISTINCT FROM brand.id
      OR version.tokens IS DISTINCT FROM p_tokens OR version.parent_version_id IS DISTINCT FROM p_parent THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM brand_versions bv
      WHERE bv.id=p_parent AND bv.brand_id=brand.id AND bv.state='published'
    ) IS DISTINCT FROM (p_parent IS NOT NULL) THEN
      RAISE EXCEPTION 'invalid brand predecessor' USING ERRCODE='23514';
    END IF;
    INSERT INTO brand_versions(id,brand_id,revision,parent_version_id,tokens,state)
    VALUES(
      p_version,brand.id,
      (SELECT coalesce(max(bv.revision),0)+1 FROM brand_versions bv WHERE bv.brand_id=brand.id),
      p_parent,p_tokens,'published'
    ) RETURNING * INTO version;
    SELECT r.id INTO scope_ref FROM entity_refs r
    WHERE r.kind='organization' AND r.organization_id=p_organization;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,scope_ref,'brand_version.published','brand_version',version.id,
      jsonb_build_object('brandId',brand.id,'revision',version.revision,'tokens',version.tokens)
    );
  END IF;
  RETURN QUERY SELECT brand.id,version.id,version.revision,version.state;
END $$;

-- As in 0022, with the site editor's path: organization managers publish
-- through ws06_publish_brand unchanged; an editor who manages only the site
-- publishes through ws06_publish_site_brand.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_brand_with_media(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_brand uuid, p_version uuid, p_name text, p_tokens jsonb,
  p_parent uuid, p_media jsonb
) RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor uuid; target uuid; existed boolean; result record;
BEGIN
  actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_site_media(actor,p_organization,p_operation,p_media);
  PERFORM pg_advisory_xact_lock(hashtextextended('site-media:brand:'||p_version::text,0));
  -- Serialize with the legacy authoring command, including no-media callers.
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:brand:' || p_organization::text || ':' || p_name,0));
  SELECT EXISTS(SELECT 1 FROM brand_versions bv WHERE bv.id=p_version) INTO existed;
  IF becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization') THEN
    SELECT * INTO STRICT result FROM becomuna_auth.ws06_publish_brand(
      p_session,p_digest,p_organization,p_brand,p_version,p_name,p_tokens,p_parent
    );
  ELSE
    SELECT * INTO STRICT result FROM becomuna_auth.ws06_publish_site_brand(
      p_session,p_digest,p_organization,target,p_brand,p_version,p_name,p_tokens,p_parent
    );
  END IF;
  IF existed THEN
    IF (SELECT coalesce(jsonb_agg(jsonb_build_array(a.purpose,a.asset_id) ORDER BY a.purpose),'[]'::jsonb)
        FROM brand_assets a WHERE a.brand_version_id=p_version)
       IS DISTINCT FROM
       (SELECT coalesce(jsonb_agg(jsonb_build_array(m->>'purpose',(m->>'uploadId')::uuid)
         ORDER BY m->>'purpose'),'[]'::jsonb) FROM jsonb_array_elements(p_media) m)
    THEN RAISE EXCEPTION 'media payload conflict' USING ERRCODE='23505'; END IF;
  ELSE
    INSERT INTO brand_assets(id,brand_version_id,asset_id,purpose)
      SELECT gen_random_uuid(),p_version,(m->>'uploadId')::uuid,m->>'purpose'
      FROM jsonb_array_elements(p_media) m;
  END IF;
  RETURN QUERY SELECT result.id,result.version_id,result.revision,result.state;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_site_brand(uuid,text,uuid,uuid,uuid,uuid,text,jsonb,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_brand_with_media(uuid,text,uuid,uuid,uuid,uuid,uuid,text,jsonb,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_brand_with_media(uuid,text,uuid,uuid,uuid,uuid,uuid,text,jsonb,uuid,jsonb) TO becomuna_app;
