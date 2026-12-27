\echo 'Becomuna forward migration 0213-website-renderer-1-23'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0212-safety-alerts'
      AND model_sha256='bdfc0cfed0f2b9056da0a40e4a25174cea5d08d3e54fc398cf1d1273288467f4'
      AND schema_sha256='54a1c18311382bd89f331f29a3dda73d3eb10211bf5fd2b428f8060844fb6d21'
  ) THEN
    RAISE EXCEPTION '0213-website-renderer-1-23 requires the 0212-safety-alerts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0213-website-renderer-1-23'
  ) THEN
    RAISE EXCEPTION '0213-website-renderer-1-23 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0213-website-renderer-1-23.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0213-website-renderer-1-23',:'model_sha256',:'schema_sha256');

COMMIT;
