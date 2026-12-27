\echo 'Becomuna forward migration 0195-website-renderer-1-22'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0194-school-operations'
      AND model_sha256='54bf8aa5fc438d956db894d280e1c045d13b3caeed07349b4d87d2f74d7bd6c5'
      AND schema_sha256='1c3a3e83511ebd9685ba1ecb91b8deb3631063be0142a4bf56834c038f83704c'
  ) THEN
    RAISE EXCEPTION '0195-website-renderer-1-22 requires the 0194-school-operations ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0195-website-renderer-1-22'
  ) THEN
    RAISE EXCEPTION '0195-website-renderer-1-22 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0195-website-renderer-1-22.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0195-website-renderer-1-22',:'model_sha256',:'schema_sha256');

COMMIT;
