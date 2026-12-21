-- Successor to 0107: trust the website-templates reference renderer 1.17.0.
--
-- Becomuna pins renderer 1.17.0 (website-templates 2ccf1ac2, reference-1.17.0
-- manifest 3aac4173…). The API installs packs only byte-identical to its pinned
-- bundle; this function independently refuses any other release identity. 1.16.0
-- stays trusted so an API still pinned to it keeps installing until the release
-- that pins 1.17.0 is deployed. It only widens the trusted set.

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
       '6c2c37eb46eb1c7e17e0155fd171b12a2525c02234313d9f8aaa5604eea4415e'),
      ('website-templates-reference', '1.17.0',
       '2ccf1ac2ace1f0824f1a5d01f057e051bf7895c7',
       '3aac4173fd40de622f1fbfe4cca10f99a9ce853a313db4da23c77809fcf00791')
    )
    AND coalesce(p_contract->'release'->>'fileSha256', '') ~ '^[a-f0-9]{64}$'
    AND coalesce(p_contract->>'packSha256', '') ~ '^[a-f0-9]{64}$'
$$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_trusted_template_release(jsonb) FROM PUBLIC;
