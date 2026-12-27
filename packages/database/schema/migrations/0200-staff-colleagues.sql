\echo 'Becomuna forward migration 0200-staff-colleagues'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0199-api-queued-email'
      AND model_sha256='1cd0de78aa86ce34f4712182155c0bde3f0261922f5ad3ddba62feaea8d62ae3'
      AND schema_sha256='a3e38e884622a52370790b24727a3606a75a3ffcc452fbe007b3a0fcec82ef6f'
  ) THEN
    RAISE EXCEPTION '0200-staff-colleagues requires the 0199-api-queued-email ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0200-staff-colleagues'
  ) THEN
    RAISE EXCEPTION '0200-staff-colleagues is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0200-staff-colleagues.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0200-staff-colleagues',:'model_sha256',:'schema_sha256');

COMMIT;
