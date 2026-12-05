\echo 'Becomuna forward migration 0037-db01-structural-integrity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0036-reporting-foundation'
      AND model_sha256='da1f0282fe7d51cdbab9c7957eb1b915c71313dec20cb73fcef08d512394f004'
      AND schema_sha256='33ee273deeecbe16df6b2e58736ea537c2178b336f52de26e3377687e8bb7311'
  ) THEN
    RAISE EXCEPTION '0037-db01-structural-integrity requires the frozen 0036-reporting-foundation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0037-db01-structural-integrity'
  ) THEN
    RAISE EXCEPTION '0037-db01-structural-integrity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0037-db01-structural-integrity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0037-db01-structural-integrity',:'model_sha256',:'schema_sha256');

COMMIT;
