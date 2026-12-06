-- Organization-managed Go Links to Sites and Classes on the existing registry (recovered from #56).
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/managed-go-links.sql
-- Extend the existing Go Link registry, preserving
-- its global code uniqueness, historical IDs and website-specific API.
ALTER TABLE public.website_go_links ALTER COLUMN website_id DROP NOT NULL;
ALTER TABLE public.website_go_links ALTER COLUMN destination DROP NOT NULL;
ALTER TABLE public.website_go_links ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.organizations(id);
ALTER TABLE public.website_go_links ADD COLUMN IF NOT EXISTS site_id uuid REFERENCES public.sites(id);
ALTER TABLE public.website_go_links ADD COLUMN IF NOT EXISTS class_id uuid REFERENCES public.classes(id);
ALTER TABLE public.website_go_links ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.website_go_links ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE public.website_go_links ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE public.website_go_links DROP CONSTRAINT website_go_links_state_allowed;
ALTER TABLE public.website_go_links ADD CONSTRAINT website_go_links_state_allowed
  CHECK(state IN ('active','paused','disabled','expired'));
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.website_go_links'::regclass AND conname='website_go_links_typed_target') THEN
    ALTER TABLE public.website_go_links ADD CONSTRAINT website_go_links_typed_target
      CHECK ((website_id IS NOT NULL AND destination IS NOT NULL AND owner_id IS NULL
    AND site_id IS NULL AND class_id IS NULL)
    OR (website_id IS NULL AND destination IS NULL AND owner_id IS NOT NULL
      AND num_nonnulls(site_id,class_id)=1 AND title IS NOT NULL
      AND length(btrim(title)) BETWEEN 1 AND 200 AND starts_at IS NOT NULL
      AND (expires_at IS NULL OR expires_at>starts_at)));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS website_go_links_owner_id_idx ON public.website_go_links(owner_id,id);

CREATE FUNCTION becomuna_auth.managed_go_target_available(
  p_owner uuid,p_site uuid,p_class uuid
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_owner AND o.status='active')
    AND ((p_site IS NOT NULL AND p_class IS NULL AND EXISTS(
      SELECT 1 FROM sites s WHERE s.id=p_site AND s.owner_id=p_owner AND s.status='active'))
    OR (p_class IS NOT NULL AND p_site IS NULL AND EXISTS(
      SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
      JOIN operations op ON op.id=d.operation_id
      WHERE c.id=p_class AND c.state IN ('planned','active') AND d.state IN ('planned','active')
        AND op.operator_id=p_owner AND op.status='active'
        AND (c.ends_at IS NULL OR c.ends_at>now())
        AND (d.ends_at IS NULL OR d.ends_at>now()))))
$$;

CREATE FUNCTION becomuna_auth.create_managed_go_link(
  p_session uuid,p_digest text,p_owner uuid,p_id uuid,p_code text,p_title text,
  p_site uuid,p_class uuid,p_starts timestamptz,p_expires timestamptz
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_link public.website_go_links%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Link unavailable' USING ERRCODE='42501';
  END IF;
  IF p_code IS NULL OR p_code COLLATE "C" !~ '^[A-Za-z0-9_-]{6,80}$'
    OR p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_starts IS NULL OR (p_expires IS NOT NULL AND p_expires<=p_starts)
    OR num_nonnulls(p_site,p_class)<>1 THEN
    RAISE EXCEPTION 'Invalid link' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.website_go_links(id,code,owner_id,title,site_id,class_id,starts_at,expires_at,state)
    SELECT p_id,p_code,p_owner,btrim(p_title),p_site,p_class,p_starts,p_expires,'active'
    WHERE becomuna_auth.managed_go_target_available(p_owner,p_site,p_class)
      AND (p_expires IS NULL OR p_expires>clock_timestamp())
    ON CONFLICT DO NOTHING RETURNING * INTO v_link;
  IF FOUND THEN
    INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'go_link.created','go_link',p_id,clock_timestamp(),
        jsonb_build_object('ownerId',p_owner,'siteId',p_site,'classId',p_class));
  ELSE
    SELECT * INTO v_link FROM website_go_links l WHERE l.id=p_id FOR UPDATE;
    IF NOT FOUND OR v_link.owner_id IS DISTINCT FROM p_owner OR v_link.code IS DISTINCT FROM p_code
      OR v_link.title IS DISTINCT FROM btrim(p_title) OR v_link.site_id IS DISTINCT FROM p_site
      OR v_link.class_id IS DISTINCT FROM p_class OR v_link.starts_at IS DISTINCT FROM p_starts
      OR v_link.expires_at IS DISTINCT FROM p_expires THEN
      IF EXISTS(SELECT 1 FROM website_go_links l WHERE l.id=p_id OR l.code=p_code) THEN
        RAISE EXCEPTION 'Link conflict' USING ERRCODE='23505';
      END IF;
      RAISE EXCEPTION 'Link unavailable' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.transition_managed_go_link(
  p_session uuid,p_digest text,p_owner uuid,p_id uuid,p_action text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_link public.website_go_links%ROWTYPE; v_state text;
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Link unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_link FROM website_go_links l WHERE l.id=p_id AND l.owner_id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Link unavailable' USING ERRCODE='42501'; END IF;
  IF p_action='revoke' THEN v_state:='disabled';
  ELSIF p_action='pause' AND v_link.state IN ('active','paused') THEN v_state:='paused';
  ELSIF p_action='resume' AND v_link.state IN ('active','paused')
    AND (v_link.expires_at IS NULL OR v_link.expires_at>clock_timestamp())
    AND becomuna_auth.managed_go_target_available(p_owner,v_link.site_id,v_link.class_id) THEN v_state:='active';
  ELSE RAISE EXCEPTION 'Invalid link transition' USING ERRCODE='23514';
  END IF;
  IF v_state<>v_link.state THEN
    UPDATE website_go_links SET state=v_state,
      revoked_at=CASE WHEN v_state='disabled' THEN clock_timestamp() ELSE revoked_at END WHERE id=p_id;
    INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'go_link.'||p_action,'go_link',p_id,clock_timestamp(),
        jsonb_build_object('ownerId',p_owner,'state',v_state));
  END IF;
  RETURN v_state;
END $$;

CREATE FUNCTION becomuna_auth.resolve_managed_go_link(p_code text)
RETURNS TABLE(id uuid,kind text,site_id uuid,class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT l.id,CASE WHEN l.site_id IS NOT NULL THEN 'site' ELSE 'class' END,l.site_id,l.class_id
  FROM website_go_links l WHERE l.code=p_code AND l.owner_id IS NOT NULL
    AND l.state='active' AND l.starts_at<=now() AND (l.expires_at IS NULL OR l.expires_at>now())
    AND becomuna_auth.managed_go_target_available(l.owner_id,l.site_id,l.class_id)
$$;

REVOKE ALL ON FUNCTION becomuna_auth.managed_go_target_available(uuid,uuid,uuid),
  becomuna_auth.create_managed_go_link(uuid,text,uuid,uuid,text,text,uuid,uuid,timestamptz,timestamptz),
  becomuna_auth.transition_managed_go_link(uuid,text,uuid,uuid,text),
  becomuna_auth.resolve_managed_go_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.create_managed_go_link(uuid,text,uuid,uuid,text,text,uuid,uuid,timestamptz,timestamptz),
  becomuna_auth.transition_managed_go_link(uuid,text,uuid,uuid,text),
  becomuna_auth.resolve_managed_go_link(text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.list_managed_go_links(
  p_session uuid,p_digest text,p_owner uuid,p_limit integer,p_after uuid,p_search text
) RETURNS TABLE(id uuid,code text,title text,kind text,site_id uuid,class_id uuid,
  state text,starts_at timestamptz,expires_at timestamptz,revoked_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Link unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT l.id,l.code,l.title,
    CASE WHEN l.site_id IS NOT NULL THEN 'site' ELSE 'class' END,l.site_id,l.class_id,
    CASE WHEN l.state='disabled' THEN 'revoked'
      WHEN l.expires_at<=now() THEN 'expired'
      WHEN l.state='paused' THEN 'paused'
      WHEN l.starts_at>now() THEN 'scheduled'
      WHEN NOT becomuna_auth.managed_go_target_available(l.owner_id,l.site_id,l.class_id) THEN 'unavailable'
      ELSE l.state END,l.starts_at,l.expires_at,l.revoked_at
    FROM website_go_links l WHERE l.owner_id=p_owner AND (p_after IS NULL OR l.id>p_after)
      AND (p_search IS NULL OR strpos(lower(l.title),lower(p_search))>0
        OR strpos(lower(l.code),lower(p_search))>0)
    ORDER BY l.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_managed_go_links(uuid,text,uuid,integer,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_managed_go_links(uuid,text,uuid,integer,uuid,text) TO becomuna_app;

-- Keep the existing website-only response and its publication gate unchanged.
-- A unified resolver projects exactly one typed destination from the same registry.
CREATE FUNCTION becomuna_auth.resolve_go_link_destination(p_code text)
RETURNS TABLE(id uuid,kind text,website_id uuid,destination text,site_id uuid,class_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RETURN QUERY SELECT m.id,m.kind,NULL::uuid,NULL::text,m.site_id,m.class_id
    FROM becomuna_auth.resolve_managed_go_link(p_code) m;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY SELECT w.id,'website'::text,w.website_id,w.destination,NULL::uuid,NULL::uuid
    FROM becomuna_auth.ws06_resolve_go_link(p_code) w;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_go_link_destination(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.resolve_go_link_destination(text) TO becomuna_app;
