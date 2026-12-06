\echo 'Becomuna forward migration 0055-attendance-operations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0054-native-access'
      AND model_sha256='b08a04390ea88967d53fe9fd8fc53de91fc27bb9e3ead9ed0a2f6a7643972b6a'
      AND schema_sha256='743b4bd49edef0e1378eebcf0e2b45962244b824fa44bf4093d30e7e7a2ff34b'
  ) THEN
    RAISE EXCEPTION '0055-attendance-operations requires the frozen 0054-native-access ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0055-attendance-operations'
  ) THEN
    RAISE EXCEPTION '0055-attendance-operations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0055-attendance-operations.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0055-attendance-operations',:'model_sha256',:'schema_sha256');

COMMIT;
