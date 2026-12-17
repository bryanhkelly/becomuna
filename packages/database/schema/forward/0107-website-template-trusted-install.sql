-- Successor to frozen 0076: platform-governed installation of trusted website template releases.
--
-- The global template registry is written only by an actor holding the platform
-- permission install_website_templates (granted to platform_operator). Organization
-- management alone is no longer sufficient. The selected organization still scopes
-- the audit event and must be managed by the actor.
--
-- Only packs of an approved release may be registered. The canonical contract is
-- becomuna-website-pack/v2 from the pinned website-templates reference bundle; the API
-- verifies every pack byte-for-byte against the deployed bundle before calling this
-- function, and this function independently refuses any other release identity.
-- Installing a later renderer release requires a successor migration that adds its
-- identity here together with the renderer upgrade. Candidate becomuna-website-pack/v1
-- contracts already stored remain renderable but can no longer be installed.

DO $$
DECLARE
  platform_role uuid;
BEGIN
  PERFORM becomuna_auth.ensure_permission('install_website_templates');
  platform_role := becomuna_auth.ensure_role(
    'platform_operator', 'Platform Super Administrator'
  );
  PERFORM becomuna_auth.ensure_role_permission(
    platform_role, 'install_website_templates'
  );
END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_trusted_template_release(p_contract jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO public, pg_temp
AS $$
  SELECT p_contract->>'kind' = 'becomuna-website-pack/v2'
    AND (p_contract->'release'->>'id',
         p_contract->'release'->>'version',
         p_contract->'release'->>'sourceRevision',
         p_contract->'release'->>'manifestSha256') IN (
      ('website-templates-reference', '1.16.0',
       '136004abd40d73dac6a9a5d7161ecd9b95c68056',
       '6c2c37eb46eb1c7e17e0155fd171b12a2525c02234313d9f8aaa5604eea4415e')
    )
    AND coalesce(p_contract->'release'->>'fileSha256', '') ~ '^[a-f0-9]{64}$'
    AND coalesce(p_contract->>'packSha256', '') ~ '^[a-f0-9]{64}$'
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_register_installed_template_pack(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_template_id uuid,
  p_version_id uuid,
  p_code text,
  p_display_name text,
  p_contract jsonb
) RETURNS TABLE(
  template_id uuid,
  version_id uuid,
  revision integer,
  state text,
  replayed boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE
  tmpl website_templates%ROWTYPE;
  ver website_template_versions%ROWTYPE;
  next_revision integer;
  pack_code text := btrim(p_code);
  label text := btrim(p_display_name);
  org_scope uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('install_website_templates') THEN
    RAISE EXCEPTION 'template installation denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT id INTO org_scope
  FROM entity_refs
  WHERE organization_id = p_organization AND kind = 'organization';
  IF org_scope IS NULL THEN
    RAISE EXCEPTION 'organization scope missing' USING ERRCODE = '23514';
  END IF;
  IF pack_code = '' OR label = '' OR coalesce(p_contract, 'null'::jsonb) = 'null'::jsonb THEN
    RAISE EXCEPTION 'invalid template pack' USING ERRCODE = '23514';
  END IF;
  IF NOT becomuna_auth.ws06_trusted_template_release(p_contract) THEN
    RAISE EXCEPTION 'untrusted template release' USING ERRCODE = '23514';
  END IF;
  IF (p_contract->'pack'->>'id') IS DISTINCT FROM pack_code THEN
    RAISE EXCEPTION 'pack code mismatch' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:template:' || pack_code, 0));

  SELECT * INTO ver FROM website_template_versions WHERE id = p_version_id;
  IF FOUND THEN
    IF ver.template_id IS DISTINCT FROM p_template_id
      OR ver.contract IS DISTINCT FROM p_contract THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN QUERY
      SELECT p_template_id, ver.id, ver.revision, ver.state, true;
    RETURN;
  END IF;

  SELECT v.* INTO ver
  FROM website_template_versions v
  JOIN website_templates t ON t.id = v.template_id
  WHERE t.code = pack_code
    AND v.state = 'published'
    AND v.contract->'release'->>'fileSha256' = p_contract->'release'->>'fileSha256';
  IF FOUND THEN
    RETURN QUERY
      SELECT ver.template_id, ver.id, ver.revision, ver.state, true;
    RETURN;
  END IF;

  SELECT * INTO tmpl FROM website_templates WHERE website_templates.code = pack_code;
  IF NOT FOUND THEN
    INSERT INTO website_templates(id, code, name)
    VALUES (p_template_id, pack_code, label);
    tmpl.id := p_template_id;
  ELSIF tmpl.id IS DISTINCT FROM p_template_id THEN
    RAISE EXCEPTION 'template identity conflict' USING ERRCODE = '23505';
  END IF;

  SELECT coalesce(max(v.revision), 0) + 1 INTO next_revision
  FROM website_template_versions v
  WHERE v.template_id = tmpl.id;

  INSERT INTO website_template_versions(
    id, template_id, revision, contract, state
  ) VALUES (
    p_version_id, tmpl.id, next_revision, p_contract, 'published'
  ) RETURNING * INTO ver;

  PERFORM becomuna_auth.ws06_record_event(
    p_session,
    org_scope,
    'website_template_version.published',
    'website_template_version',
    ver.id,
    jsonb_build_object(
      'templateCode', pack_code,
      'revision', ver.revision,
      'fileSha256', p_contract->'release'->>'fileSha256',
      'releaseId', p_contract->'release'->>'id',
      'manifestSha256', p_contract->'release'->>'manifestSha256'
    )
  );

  RETURN QUERY
    SELECT tmpl.id, ver.id, ver.revision, ver.state, false;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_trusted_template_release(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_register_installed_template_pack(
  uuid, text, uuid, uuid, uuid, text, text, jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_register_installed_template_pack(
  uuid, text, uuid, uuid, uuid, text, text, jsonb
) TO becomuna_app;
