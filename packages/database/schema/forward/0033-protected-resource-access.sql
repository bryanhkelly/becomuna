-- Protected access is version-bound. Reject preexisting envelopes without
-- verified fingerprints; never fabricate replay evidence or discard secrets.
ALTER TABLE public.external_resource_versions ADD COLUMN IF NOT EXISTS access_fingerprint text;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.external_resource_versions'::regclass
      AND conname='external_resource_versions_fingerprint_check'
  ) THEN
    ALTER TABLE public.external_resource_versions
      ADD CONSTRAINT external_resource_versions_fingerprint_check CHECK ((access_envelope IS NULL AND access_fingerprint IS NULL) OR (access_envelope IS NOT NULL AND access_fingerprint IS NOT NULL AND access_fingerprint ~ '^[0-9a-f]{64}$'));
  END IF;
END $$;

DROP FUNCTION becomuna_auth.register_external_resource(uuid,text,uuid,uuid,uuid,text,text,text,text,text,text);
CREATE FUNCTION becomuna_auth.register_external_resource(
  p_session uuid,p_digest text,p_owner uuid,p_resource uuid,p_version uuid,p_provider text,p_kind text,
  p_key text,p_url text,p_access_envelope text,p_resolution text,p_fingerprint text
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_existing public.external_resources%ROWTYPE;
  v_version public.external_resource_versions%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';
  END IF;
  IF p_resolution NOT IN ('recognized','unclassified') THEN
    RAISE EXCEPTION 'Initial resolution is recognition only' USING ERRCODE='23514';
  END IF;
  IF (p_access_envelope IS NULL) <> (p_fingerprint IS NULL)
    OR (p_fingerprint IS NOT NULL AND p_fingerprint !~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'Protected resource access is invalid' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id=p_owner AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_existing FROM public.external_resources WHERE id=p_resource;
  IF FOUND THEN
    IF v_existing.owner_id IS DISTINCT FROM p_owner OR v_existing.provider IS DISTINCT FROM p_provider
      OR v_existing.resource_kind IS DISTINCT FROM p_kind OR v_existing.external_key IS DISTINCT FROM p_key
      OR v_existing.created_by IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Resource replay conflict' USING ERRCODE='23505';
    END IF;
    SELECT * INTO v_version FROM public.external_resource_versions WHERE id=p_version AND resource_id=p_resource AND revision=1;
    IF NOT FOUND OR v_version.canonical_url IS DISTINCT FROM p_url
      OR v_version.access_fingerprint IS DISTINCT FROM p_fingerprint
      OR v_version.resolution_state IS DISTINCT FROM p_resolution THEN
      RAISE EXCEPTION 'Resource replay conflict' USING ERRCODE='23505';
    END IF;
    RETURN p_resource;
  END IF;
  INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,created_by,state)
    VALUES(p_resource,p_owner,p_provider,p_kind,p_key,v_actor,'active');
  INSERT INTO public.external_resource_versions(id,resource_id,revision,canonical_url,access_envelope,resolution_state,access_kind,resolved_by,resolved_at,access_fingerprint)
    VALUES(p_version,p_resource,1,p_url,p_access_envelope,p_resolution,'unknown',v_actor,clock_timestamp(),p_fingerprint);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'resource.registered','external_resource',p_resource,clock_timestamp(),
      jsonb_build_object('ownerId',p_owner,'versionId',p_version,'provider',p_provider,'kind',p_kind));
  RETURN p_resource;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.register_external_resource(uuid,text,uuid,uuid,uuid,text,text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.register_external_resource(uuid,text,uuid,uuid,uuid,text,text,text,text,text,text,text) TO becomuna_app;
