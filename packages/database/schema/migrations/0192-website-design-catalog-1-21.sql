\echo 'Becomuna forward migration 0192-website-design-catalog-1-21'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0191-website-renderer-1-21'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='79cfef4029feb5a9c37fb3be14ad77977321591cc444cc80d5aaf485acff425e'
  ) THEN
    RAISE EXCEPTION '0192-website-design-catalog-1-21 requires the 0191-website-renderer-1-21 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0192-website-design-catalog-1-21'
  ) THEN
    RAISE EXCEPTION '0192-website-design-catalog-1-21 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0192-website-design-catalog-1-21.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0192-website-design-catalog-1-21',:'model_sha256',:'schema_sha256');

COMMIT;
