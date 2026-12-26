\echo 'Becomuna forward migration 0188-website-design-catalog-1-19'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0187-website-renderer-1-19'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='656d7391c82dfbaf70c93811400a73aa36989c2d45322ee2e113b6498a54c2e6'
  ) THEN
    RAISE EXCEPTION '0188-website-design-catalog-1-19 requires the 0187-website-renderer-1-19 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0188-website-design-catalog-1-19'
  ) THEN
    RAISE EXCEPTION '0188-website-design-catalog-1-19 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0188-website-design-catalog-1-19.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0188-website-design-catalog-1-19',:'model_sha256',:'schema_sha256');

COMMIT;
