\echo 'Becomuna forward migration 0216-site-owned-domains'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0215-site-class-enrollments'
      AND model_sha256='bdfc0cfed0f2b9056da0a40e4a25174cea5d08d3e54fc398cf1d1273288467f4'
      AND schema_sha256='77a15778d51e40af168d047550ce3519c6b0fd52f2f964def568b8fdbe4bf946'
  ) THEN
    RAISE EXCEPTION '0216-site-owned-domains requires the 0215-site-class-enrollments ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0216-site-owned-domains'
  ) THEN
    RAISE EXCEPTION '0216-site-owned-domains is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0216-site-owned-domains.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0216-site-owned-domains',:'model_sha256',:'schema_sha256');

COMMIT;
