\echo 'Becomuna forward migration 0160-program-configuration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0159-site-compliance-documents'
      AND model_sha256='bb4b5764e9f52704ea95edc94c53e85cddd4a5f54dd1b71aa88f1e5824579166'
      AND schema_sha256='29e1b8ab2efe8e864e1c11c244302efcf963f2e168c753a63efece3433877f71'
  ) THEN
    RAISE EXCEPTION '0160-program-configuration requires the 0159-site-compliance-documents ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0160-program-configuration'
  ) THEN
    RAISE EXCEPTION '0160-program-configuration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0160-program-configuration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0160-program-configuration',:'model_sha256',:'schema_sha256');

COMMIT;
