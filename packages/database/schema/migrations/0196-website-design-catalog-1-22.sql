\echo 'Becomuna forward migration 0196-website-design-catalog-1-22'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0195-website-renderer-1-22'
      AND model_sha256='54bf8aa5fc438d956db894d280e1c045d13b3caeed07349b4d87d2f74d7bd6c5'
      AND schema_sha256='ef01bba6fdfeb71e517db606011e3ca788c64b7afc70c77e1bcfd6fa586ae444'
  ) THEN
    RAISE EXCEPTION '0196-website-design-catalog-1-22 requires the 0195-website-renderer-1-22 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0196-website-design-catalog-1-22'
  ) THEN
    RAISE EXCEPTION '0196-website-design-catalog-1-22 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0196-website-design-catalog-1-22.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0196-website-design-catalog-1-22',:'model_sha256',:'schema_sha256');

COMMIT;
