-- Register validated versioned website design packs into the canonical global template registry.

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_register_installed_template_pack(
  p_session uuid,
  p_digest text,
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
  platform_scope uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('install_website_template_release') THEN
    RAISE EXCEPTION 'platform access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT er.id INTO platform_scope
  FROM entity_refs er
  WHERE er.kind = 'organization'
    AND er.organization_id = '10000000-0000-4000-8000-000000000001'::uuid;
  IF platform_scope IS NULL THEN
    SELECT er.id INTO platform_scope
    FROM entity_refs er
    WHERE er.kind = 'organization'
    ORDER BY er.id
    LIMIT 1;
  END IF;
  IF platform_scope IS NULL THEN
    RAISE EXCEPTION 'platform scope missing' USING ERRCODE = '23514';
  END IF;
  IF pack_code = '' OR label = '' OR coalesce(p_contract, 'null'::jsonb) = 'null'::jsonb THEN
    RAISE EXCEPTION 'invalid template pack' USING ERRCODE = '23514';
  END IF;
  IF p_contract->>'kind' IS DISTINCT FROM 'becomuna-website-pack/v1' THEN
    RAISE EXCEPTION 'unsupported template contract' USING ERRCODE = '23514';
  END IF;
  IF (p_contract->'pack'->>'id') IS DISTINCT FROM pack_code THEN
    RAISE EXCEPTION 'pack code mismatch' USING ERRCODE = '23514';
  END IF;
  IF (p_contract->'release'->>'fileSha256') IS NULL
    OR (p_contract->>'packSha256') IS NULL THEN
    RAISE EXCEPTION 'missing release provenance' USING ERRCODE = '23514';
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
    platform_scope,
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

DO $$
DECLARE
  platform_role uuid;
BEGIN
  SELECT id INTO platform_role FROM roles WHERE code = 'platform_operator';
  IF platform_role IS NOT NULL THEN
    PERFORM becomuna_auth.ensure_role_permission(
      platform_role,
      'install_website_template_release'
    );
  END IF;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_register_installed_template_pack(
  uuid, text, uuid, uuid, text, text, jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_register_installed_template_pack(
  uuid, text, uuid, uuid, text, text, jsonb
) TO becomuna_app;