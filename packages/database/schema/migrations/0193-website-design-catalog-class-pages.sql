\echo 'Becomuna forward migration 0193-website-design-catalog-class-pages'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0192-website-design-catalog-1-21'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='029e7ce611cb772956ec410a8bebbd0260e6672f8208b9a23333d79771a97b40'
  ) THEN
    RAISE EXCEPTION '0193-website-design-catalog-class-pages requires the 0192-website-design-catalog-1-21 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0193-website-design-catalog-class-pages'
  ) THEN
    RAISE EXCEPTION '0193-website-design-catalog-class-pages is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0193-website-design-catalog-class-pages.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0193-website-design-catalog-class-pages',:'model_sha256',:'schema_sha256');

COMMIT;
