-- Media associations are created atomically with immutable brand/site versions.
-- The file platform owns storage identity and scan evidence; Launch owns use.
CREATE FUNCTION becomuna_auth.require_site_media(
  p_actor uuid, p_organization uuid, p_operation uuid, p_media jsonb
) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_media IS NULL OR jsonb_typeof(p_media)<>'array' THEN
    RAISE EXCEPTION 'invalid media declaration' USING ERRCODE='23514';
  END IF;
  IF jsonb_array_length(p_media)>20 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_media) m
    WHERE jsonb_typeof(m)<>'object' OR NOT (m ? 'uploadId' AND m ? 'purpose')
      OR m->>'uploadId' IS NULL OR (m->>'uploadId') !~
        '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      OR m->>'purpose' IS NULL OR (m->>'purpose') !~ '^[a-z][a-z0-9_-]{0,63}$'
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_media) m
    GROUP BY m->>'purpose' HAVING count(*)>1
  ) THEN
    RAISE EXCEPTION 'invalid media declaration' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_media) m
    WHERE NOT EXISTS (
      SELECT 1 FROM file_upload_intents f JOIN assets a ON a.id=f.activated_asset_id
      WHERE f.id=(m->>'uploadId')::uuid AND f.actor_id=p_actor
        AND f.organization_id=p_organization AND f.operation_id=p_operation
        AND f.state='verified' AND f.recipient_id IS NULL
        AND f.assignment_revision_id IS NULL
        AND f.content_type IN ('image/png','image/jpeg','image/webp','image/gif','image/avif')
        AND a.owner_id=p_organization AND a.digest=f.sha256 AND a.mime_type=f.content_type
    )
  ) THEN
    RAISE EXCEPTION 'media upload is not authorized' USING ERRCODE='42501';
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.ws06_publish_brand_with_media(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_brand uuid, p_version uuid, p_name text, p_tokens jsonb,
  p_parent uuid, p_media jsonb
) RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor uuid; existed boolean; result record;
BEGIN
  actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_site_media(actor,p_organization,p_operation,p_media);
  PERFORM pg_advisory_xact_lock(hashtextextended('site-media:brand:'||p_version::text,0));
  -- Serialize with the legacy authoring command, including no-media callers.
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:brand:' || p_organization::text || ':' || p_name,0));
  SELECT EXISTS(SELECT 1 FROM brand_versions bv WHERE bv.id=p_version) INTO existed;
  SELECT * INTO STRICT result FROM becomuna_auth.ws06_publish_brand(
    p_session,p_digest,p_organization,p_brand,p_version,p_name,p_tokens,p_parent
  );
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

CREATE FUNCTION becomuna_auth.ws06_create_website_revision_with_media(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_revision_id uuid, p_template_version uuid,
  p_brand_version uuid, p_content jsonb, p_media jsonb
) RETURNS TABLE(id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor uuid; existed boolean; result record;
BEGIN
  actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_site_media(actor,p_organization,p_operation,p_media);
  PERFORM pg_advisory_xact_lock(hashtextextended('site-media:revision:'||p_revision_id::text,0));
  -- The existing revision command serializes on its website row.
  PERFORM 1 FROM websites w WHERE w.id=p_website FOR UPDATE;
  SELECT EXISTS(SELECT 1 FROM website_revisions r WHERE r.id=p_revision_id) INTO existed;
  SELECT * INTO STRICT result FROM becomuna_auth.ws06_create_website_revision(
    p_session,p_digest,p_organization,p_operation,p_site,p_website,
    p_revision_id,p_template_version,p_brand_version,p_content
  );
  IF existed THEN
    IF (SELECT coalesce(jsonb_agg(jsonb_build_array(a.purpose,a.asset_id) ORDER BY a.purpose),'[]'::jsonb)
        FROM website_revision_assets a WHERE a.website_revision_id=p_revision_id)
       IS DISTINCT FROM
       (SELECT coalesce(jsonb_agg(jsonb_build_array(m->>'purpose',(m->>'uploadId')::uuid)
         ORDER BY m->>'purpose'),'[]'::jsonb) FROM jsonb_array_elements(p_media) m)
    THEN RAISE EXCEPTION 'media payload conflict' USING ERRCODE='23505'; END IF;
  ELSE
    INSERT INTO website_revision_assets(id,website_revision_id,asset_id,purpose)
      SELECT gen_random_uuid(),p_revision_id,(m->>'uploadId')::uuid,m->>'purpose'
      FROM jsonb_array_elements(p_media) m;
  END IF;
  RETURN QUERY SELECT result.id,result.revision,result.state;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.require_site_media(uuid,uuid,uuid,jsonb) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_brand_with_media(uuid,text,uuid,uuid,uuid,uuid,uuid,text,jsonb,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_website_revision_with_media(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_brand_with_media(uuid,text,uuid,uuid,uuid,uuid,uuid,text,jsonb,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_website_revision_with_media(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,jsonb) TO becomuna_app;
-- Keep existing callable commands for legacy clients and scenario compatibility.
-- Neither legacy command can write or mutate media associations.
