-- Stable friendly organization and Site route identity with scoped resolution (recovered from #55).
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/friendly-site-identity.sql
-- Friendly route identity. Display names are not keys.
-- UUIDs stay canonical; slugs are optional, explicitly claimed and stable.
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS route_slug text;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.organizations'::regclass AND conname='organizations_route_slug_format') THEN
    ALTER TABLE public.organizations ADD CONSTRAINT organizations_route_slug_format
      CHECK (route_slug IS NULL OR (length(route_slug) BETWEEN 1 AND 80
        AND route_slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
  END IF;
END $$;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.organizations'::regclass AND conname='organizations_route_slug_key') THEN
    ALTER TABLE public.organizations ADD CONSTRAINT organizations_route_slug_key
      UNIQUE(route_slug);
  END IF;
END $$;
ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS route_slug text;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.sites'::regclass AND conname='sites_route_slug_format') THEN
    ALTER TABLE public.sites ADD CONSTRAINT sites_route_slug_format
      CHECK (route_slug IS NULL OR (length(route_slug) BETWEEN 1 AND 80
        AND route_slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
  END IF;
END $$;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.sites'::regclass AND conname='sites_owner_id_route_slug_key') THEN
    ALTER TABLE public.sites ADD CONSTRAINT sites_owner_id_route_slug_key
      UNIQUE(owner_id,route_slug);
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.claim_friendly_site_identity(
  p_session uuid,p_digest text,p_owner uuid,p_site uuid,
  p_organization_slug text,p_site_slug text
) RETURNS TABLE(organization_id uuid,site_id uuid,organization_slug text,site_slug text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_organization public.organizations%ROWTYPE;
  v_site public.sites%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Site unavailable' USING ERRCODE='42501';
  END IF;
  IF p_organization_slug IS NULL OR p_site_slug IS NULL
    OR length(p_organization_slug) NOT BETWEEN 1 AND 80
    OR length(p_site_slug) NOT BETWEEN 1 AND 80
    OR p_organization_slug COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    OR p_site_slug COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN
    RAISE EXCEPTION 'Invalid route identity' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_organization FROM public.organizations o
    WHERE o.id=p_owner AND o.status IN ('draft','active') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_site FROM public.sites s
    WHERE s.id=p_site AND s.owner_id=p_owner AND s.status IN ('draft','active') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable' USING ERRCODE='42501'; END IF;
  IF (v_organization.route_slug IS NOT NULL AND v_organization.route_slug<>p_organization_slug)
    OR (v_site.route_slug IS NOT NULL AND v_site.route_slug<>p_site_slug) THEN
    RAISE EXCEPTION 'Route identity already claimed' USING ERRCODE='23505';
  END IF;
  IF v_organization.route_slug IS NULL THEN
    UPDATE public.organizations SET route_slug=p_organization_slug WHERE id=p_owner;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'route.organization.claimed','organization',p_owner,
        clock_timestamp(),jsonb_build_object('slug',p_organization_slug));
  END IF;
  IF v_site.route_slug IS NULL THEN
    UPDATE public.sites SET route_slug=p_site_slug WHERE id=p_site;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'route.site.claimed','site',p_site,
        clock_timestamp(),jsonb_build_object('organizationId',p_owner,'slug',p_site_slug));
  END IF;
  RETURN QUERY SELECT p_owner,p_site,p_organization_slug,p_site_slug;
END $$;

CREATE FUNCTION becomuna_auth.resolve_friendly_site_identity(
  p_session uuid,p_digest text,p_organization_slug text,p_site_slug text,
  p_selected_organization uuid,p_selected_operation uuid,p_selected_site uuid
) RETURNS TABLE(organization_id uuid,site_id uuid,organization_slug text,site_slug text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY SELECT o.id,s.id,o.route_slug,s.route_slug
    FROM public.organizations o
    JOIN public.sites s ON s.owner_id=o.id
    WHERE o.route_slug=p_organization_slug AND s.route_slug=p_site_slug
      AND o.status IN ('draft','active') AND s.status IN ('draft','active')
      AND (p_selected_organization IS NULL OR o.id=p_selected_organization)
      AND (p_selected_site IS NULL OR s.id=p_selected_site)
      AND (p_selected_operation IS NULL OR EXISTS(
        SELECT 1 FROM public.operation_sites os JOIN public.operations op ON op.id=os.operation_id
        WHERE os.site_id=s.id AND os.operation_id=p_selected_operation
          AND op.operator_id=o.id AND os.valid_from<=now()
          AND (os.valid_to IS NULL OR os.valid_to>now())
      ))
      AND EXISTS(
        SELECT 1 FROM public.entity_refs ref WHERE ref.site_id=s.id AND ref.kind='site'
          AND becomuna_auth.actor_reads_scope(ref.id)
      );
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.claim_friendly_site_identity(uuid,text,uuid,uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_friendly_site_identity(uuid,text,text,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_friendly_site_identity(uuid,text,uuid,uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.resolve_friendly_site_identity(uuid,text,text,text,uuid,uuid,uuid) TO becomuna_app;
