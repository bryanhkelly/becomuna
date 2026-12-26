\echo 'Becomuna forward migration 0194-school-operations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0193-website-design-catalog-class-pages'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='e9a4d94b0e56d69ec7e9074aa6fb30eec2fbce6fd91cf9ad3e56b1b7160ad601'
  ) THEN
    RAISE EXCEPTION '0194-school-operations requires the 0193-website-design-catalog-class-pages ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0194-school-operations'
  ) THEN
    RAISE EXCEPTION '0194-school-operations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0194-school-operations.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0194-school-operations',:'model_sha256',:'schema_sha256');

COMMIT;
