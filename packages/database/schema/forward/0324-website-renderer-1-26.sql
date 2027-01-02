-- 0324: trust the website-templates reference renderer 1.26.0.
--
-- Becomuna pins renderer 1.26.0 (website-templates 99c31138, reference-1.26.0
-- manifest f5120400), which shows each program's own way in, keeps a closed
-- program listed with its state, and leaves blank sections out. The API installs
-- packs only byte-identical to its pinned bundle; this function independently
-- refuses any other release identity. The releases trusted before stay trusted.
-- It only widens the trusted set.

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
       '3aac4173fd40de622f1fbfe4cca10f99a9ce853a313db4da23c77809fcf00791'),
      ('website-templates-reference', '1.20.0',
       'f4b5cd7daabae4f3c84bc7f1a54b7feabf604a97',
       '3df74a32a5c46ddfb59a3593e94586cd5353213fc63f80754194b9367b89e7de'),
      ('website-templates-reference', '1.21.0',
       '3026418718dab26fa213e72db58c9809946b1940',
       '26ae29804e9cc7a88152aa78761808d1ef2ebb01e855c83bb88e2d574f57ffa3'),
      ('website-templates-reference', '1.22.0',
       '19eb501d21c74a76cf2f1bb914b1127518167657',
       '85dfdf823bd04e02b7443b277988b38c4a699c7457baf1890afa64148eb983cf'),
      ('website-templates-reference', '1.23.0',
       '57b05ebbd3709ebe3d98f7087b194b39a1589e00',
       'd6a158cc1dba9a9c57906a6ff1e10494c88a253a14cea505356e6857093c8cd5'),
      ('website-templates-reference', '1.25.0',
       '69524dbeaba31d94b905d6bcb967a100cf26050d',
       'd42fe116e5a564f8afdd21fe091e37c9508414ef90502ae2009aa7f734ce3cf2'),
      ('website-templates-reference', '1.26.0',
       '99c31138e082b56e583ff574ab12b6a63f4283ee',
       'f5120400d24a22646a5c8dea63cc237d06b995f04400d6f34d50828fab2bfae8')
    )
    AND coalesce(p_contract->'release'->>'fileSha256', '') ~ '^[a-f0-9]{64}$'
    AND coalesce(p_contract->>'packSha256', '') ~ '^[a-f0-9]{64}$'
$$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_trusted_template_release(jsonb) FROM PUBLIC;
