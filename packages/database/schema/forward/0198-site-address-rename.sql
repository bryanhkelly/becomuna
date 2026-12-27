-- Site address names can change, and links with the old names keep working.
--
-- The 0062 claim refused any change, so a typing mistake or a new name was
-- permanent. The claim now also renames. A name an organization or site gives
-- up is kept here and stays reserved for it: an old link opens the same site,
-- and nobody else can take the name over. Taking an old name back removes its
-- entry. Resolution returns the current names, so a caller can correct the
-- address it was given. Access rules are unchanged.

CREATE TABLE public.organization_route_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  route_slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.organization_route_aliases FROM PUBLIC, becomuna_app;

CREATE TABLE public.site_route_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.organizations(id),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  route_slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, route_slug)
);
REVOKE ALL ON public.site_route_aliases FROM PUBLIC, becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_friendly_site_identity(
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
  -- A name is unique across current and old names, which no single constraint
  -- covers. Name changes are rare, so they run one at a time.
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna.friendly-site-identity',0));
  SELECT * INTO v_organization FROM public.organizations o
    WHERE o.id=p_owner AND o.status IN ('draft','active') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_site FROM public.sites s
    WHERE s.id=p_site AND s.owner_id=p_owner AND s.status IN ('draft','active') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.organization_route_aliases a
      WHERE a.route_slug=p_organization_slug AND a.organization_id<>p_owner)
    OR EXISTS(SELECT 1 FROM public.site_route_aliases a
      WHERE a.owner_id=p_owner AND a.route_slug=p_site_slug AND a.site_id<>p_site) THEN
    RAISE EXCEPTION 'Route identity already claimed' USING ERRCODE='23505';
  END IF;
  IF v_organization.route_slug IS DISTINCT FROM p_organization_slug THEN
    DELETE FROM public.organization_route_aliases a
      WHERE a.organization_id=p_owner AND a.route_slug=p_organization_slug;
    UPDATE public.organizations SET route_slug=p_organization_slug WHERE id=p_owner;
    IF v_organization.route_slug IS NOT NULL THEN
      INSERT INTO public.organization_route_aliases(organization_id,route_slug)
        VALUES(p_owner,v_organization.route_slug);
    END IF;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,
        CASE WHEN v_organization.route_slug IS NULL THEN 'route.organization.claimed' ELSE 'route.organization.renamed' END,
        'organization',p_owner,clock_timestamp(),
        jsonb_strip_nulls(jsonb_build_object('slug',p_organization_slug,'previousSlug',v_organization.route_slug)));
  END IF;
  IF v_site.route_slug IS DISTINCT FROM p_site_slug THEN
    DELETE FROM public.site_route_aliases a
      WHERE a.owner_id=p_owner AND a.site_id=p_site AND a.route_slug=p_site_slug;
    UPDATE public.sites SET route_slug=p_site_slug WHERE id=p_site;
    IF v_site.route_slug IS NOT NULL THEN
      INSERT INTO public.site_route_aliases(owner_id,site_id,route_slug)
        VALUES(p_owner,p_site,v_site.route_slug);
    END IF;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,
        CASE WHEN v_site.route_slug IS NULL THEN 'route.site.claimed' ELSE 'route.site.renamed' END,
        'site',p_site,clock_timestamp(),
        jsonb_strip_nulls(jsonb_build_object('organizationId',p_owner,'slug',p_site_slug,'previousSlug',v_site.route_slug)));
  END IF;
  RETURN QUERY SELECT p_owner,p_site,p_organization_slug,p_site_slug;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.resolve_friendly_site_identity(
  p_session uuid,p_digest text,p_organization_slug text,p_site_slug text,
  p_selected_organization uuid,p_selected_operation uuid,p_selected_site uuid
) RETURNS TABLE(organization_id uuid,site_id uuid,organization_slug text,site_slug text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY SELECT o.id,s.id,o.route_slug,s.route_slug
    FROM public.organizations o
    JOIN public.sites s ON s.owner_id=o.id
    WHERE (o.route_slug=p_organization_slug OR EXISTS(
        SELECT 1 FROM public.organization_route_aliases a
        WHERE a.organization_id=o.id AND a.route_slug=p_organization_slug))
      AND (s.route_slug=p_site_slug OR EXISTS(
        SELECT 1 FROM public.site_route_aliases a
        WHERE a.owner_id=o.id AND a.site_id=s.id AND a.route_slug=p_site_slug))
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
