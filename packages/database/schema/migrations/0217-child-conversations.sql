\echo 'Becomuna forward migration 0217-child-conversations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0216-site-owned-domains'
      AND model_sha256='bdfc0cfed0f2b9056da0a40e4a25174cea5d08d3e54fc398cf1d1273288467f4'
      AND schema_sha256='f617281bbc997aec1d9f09e29db7fcaae9b5ecc26fba2c800587aae4d0de7a71'
  ) THEN
    RAISE EXCEPTION '0217-child-conversations requires the 0216-site-owned-domains ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0217-child-conversations'
  ) THEN
    RAISE EXCEPTION '0217-child-conversations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0217-child-conversations.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0217-child-conversations',:'model_sha256',:'schema_sha256');

COMMIT;
