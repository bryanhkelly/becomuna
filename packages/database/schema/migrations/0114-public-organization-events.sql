\echo 'Becomuna forward migration 0114-public-organization-events'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0108-product-activity'
      AND model_sha256='e76052ad75704c23cfbef396a661d3e10aed46e9cb8c728b2ed91380817732b2'
      AND schema_sha256='cdf830f3d97733104cd03d567ad4a6c1ca52afb3d998d23ee9064f523f73be2c'
  ) THEN
    RAISE EXCEPTION '0114-public-organization-events requires the frozen 0108-product-activity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0114-public-organization-events'
  ) THEN
    RAISE EXCEPTION '0114-public-organization-events is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0114-public-organization-events.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0114-public-organization-events',:'model_sha256',:'schema_sha256');

COMMIT;
