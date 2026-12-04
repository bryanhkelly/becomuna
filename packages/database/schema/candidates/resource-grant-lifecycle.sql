-- Unallocated successor to protected resource access. Integrate into the
-- canonical forward artifact only after serial migration allocation.
CREATE FUNCTION becomuna_auth.issue_external_resource_grant(
  p_session uuid,p_digest text,p_owner uuid,p_resource uuid,p_grant uuid,
  p_grantee uuid,p_purpose text,p_valid_from timestamptz,p_valid_to timestamptz
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_existing public.external_resource_grants%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.external_resources r JOIN public.organizations o ON o.id=r.owner_id
    WHERE r.id=p_resource AND r.owner_id=p_owner AND r.state='active' AND o.status='active' FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_existing FROM public.external_resource_grants WHERE id=p_grant;
  IF FOUND THEN
    IF v_existing.resource_id IS DISTINCT FROM p_resource OR v_existing.grantee_id IS DISTINCT FROM p_grantee
      OR v_existing.purpose IS DISTINCT FROM p_purpose OR v_existing.valid_from IS DISTINCT FROM p_valid_from
      OR v_existing.valid_to IS DISTINCT FROM p_valid_to OR v_existing.granted_by IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Grant replay conflict' USING ERRCODE='23505';
    END IF;
    RETURN p_grant;
  END IF;
  IF p_grantee IS NULL OR p_grantee=p_owner OR p_purpose IS NULL
    OR p_purpose NOT IN ('instruction','meeting','website','distribution')
    OR p_valid_from IS NULL OR p_valid_from>v_now
    OR (p_valid_to IS NOT NULL AND p_valid_to<=v_now) THEN
    RAISE EXCEPTION 'Invalid resource grant' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id=p_grantee AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Grantee unavailable' USING ERRCODE='42501'; END IF;
  INSERT INTO public.external_resource_grants(id,resource_id,grantee_id,purpose,valid_from,valid_to,granted_by)
    VALUES(p_grant,p_resource,p_grantee,p_purpose,p_valid_from,p_valid_to,v_actor);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'resource.grant.issued','external_resource_grant',p_grant,v_now,
      jsonb_build_object('resourceId',p_resource,'ownerId',p_owner,'granteeId',p_grantee,'purpose',p_purpose));
  RETURN p_grant;
END $$;

CREATE FUNCTION becomuna_auth.revoke_external_resource_grant(
  p_session uuid,p_digest text,p_owner uuid,p_resource uuid,p_grant uuid
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_existing public.external_resource_grants%ROWTYPE;
  v_now timestamptz;
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.external_resources WHERE id=p_resource AND owner_id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_existing FROM public.external_resource_grants
    WHERE id=p_grant AND resource_id=p_resource FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Grant unavailable' USING ERRCODE='42501'; END IF;
  IF v_existing.revoked_at IS NOT NULL THEN RETURN p_grant; END IF;
  v_now := clock_timestamp();
  IF v_existing.valid_from>v_now THEN
    RAISE EXCEPTION 'Scheduled grant cannot yet be revoked under the current validity constraint' USING ERRCODE='23514';
  END IF;
  UPDATE public.external_resource_grants SET revoked_at=v_now,revoked_by=v_actor WHERE id=p_grant;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'resource.grant.revoked','external_resource_grant',p_grant,v_now,
      jsonb_build_object('resourceId',p_resource,'ownerId',p_owner,'granteeId',v_existing.grantee_id,'purpose',v_existing.purpose));
  RETURN p_grant;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.issue_external_resource_grant(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz),
  becomuna_auth.revoke_external_resource_grant(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_external_resource_grant(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz),
  becomuna_auth.revoke_external_resource_grant(uuid,text,uuid,uuid,uuid) TO becomuna_app;

-- Owner sees grant history; consumer sees only currently usable grants.
-- No access envelopes, fingerprints or provider credentials are projected.
CREATE FUNCTION becomuna_auth.list_external_resource_grants(
  p_session uuid,p_digest text,p_organization uuid,p_direction text,
  p_limit integer,p_after uuid
) RETURNS TABLE(grant_id uuid,resource_id uuid,owner_id uuid,grantee_id uuid,
  purpose text,valid_from timestamptz,valid_to timestamptz,revoked_at timestamptz,
  state text,provider text,resource_kind text,version_id uuid,meeting_id uuid,title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    OR p_direction IS NULL OR p_direction NOT IN ('issued','received') THEN
    RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
    SELECT g.id,r.id,r.owner_id,g.grantee_id,g.purpose,g.valid_from,g.valid_to,g.revoked_at,
      CASE WHEN g.revoked_at IS NOT NULL THEN 'revoked'
           WHEN g.valid_to<=now() THEN 'expired'
           WHEN g.valid_from>now() THEN 'scheduled'
           WHEN r.state<>'active' OR own.status<>'active' OR recipient.status<>'active' THEN 'unavailable'
           ELSE 'active' END,
      r.provider,r.resource_kind,v.id,m.id,v.title
    FROM public.external_resource_grants g
    JOIN public.external_resources r ON r.id=g.resource_id
    JOIN public.organizations own ON own.id=r.owner_id
    JOIN public.organizations recipient ON recipient.id=g.grantee_id
    JOIN LATERAL (
      SELECT rv.id,rv.title FROM public.external_resource_versions rv
      WHERE rv.resource_id=r.id ORDER BY rv.revision DESC LIMIT 1
    ) v ON true
    LEFT JOIN public.virtual_meetings m ON m.resource_id=r.id AND m.state='active'
    WHERE (p_after IS NULL OR g.id>p_after)
      AND ((p_direction='issued' AND r.owner_id=p_organization)
        OR (p_direction='received' AND g.grantee_id=p_organization
          AND r.state='active' AND own.status='active' AND recipient.status='active'
          AND g.revoked_at IS NULL AND g.valid_from<=now()
          AND (g.valid_to IS NULL OR g.valid_to>now())))
    ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_external_resource_grants(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_external_resource_grants(uuid,text,uuid,text,integer,uuid) TO becomuna_app;
