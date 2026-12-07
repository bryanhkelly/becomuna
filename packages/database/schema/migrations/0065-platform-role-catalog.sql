\echo 'Becomuna forward migration 0065-platform-role-catalog'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0064-instruction-participant-scope'
      AND model_sha256='8ee99d35ed3101055536d78e45ed9d5d8d82dc8cb3cf1c3b390c0aee9dd3ca9b'
      AND schema_sha256='9ca9448b07cd1ec8e5f41f726d45543b77a8b4a62815ccc2fce723546d7ab0c3'
  ) THEN
    RAISE EXCEPTION '0065-platform-role-catalog requires the frozen 0064-instruction-participant-scope ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0065-platform-role-catalog'
  ) THEN
    RAISE EXCEPTION '0065-platform-role-catalog is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0065-platform-role-catalog.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0065-platform-role-catalog',:'model_sha256',:'schema_sha256');

COMMIT;
