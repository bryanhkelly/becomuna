\echo 'Becomuna forward migration 0066-generation-execution-accounting'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0065-platform-role-catalog'
      AND model_sha256='8ee99d35ed3101055536d78e45ed9d5d8d82dc8cb3cf1c3b390c0aee9dd3ca9b'
      AND schema_sha256='e4a6320f1996d08a7d2e75dbacff618fdb7acbccd363627977192697cfb30f1d'
  ) THEN
    RAISE EXCEPTION '0066-generation-execution-accounting requires the frozen 0065-platform-role-catalog ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0066-generation-execution-accounting'
  ) THEN
    RAISE EXCEPTION '0066-generation-execution-accounting is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0066-generation-execution-accounting.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0066-generation-execution-accounting',:'model_sha256',:'schema_sha256');

COMMIT;
