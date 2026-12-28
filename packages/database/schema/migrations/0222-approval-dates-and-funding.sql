\echo 'Becomuna forward migration 0222-approval-dates-and-funding'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0221-replay-and-policy-owner'
      AND model_sha256='0e63945b829efc1493fd92f757725d6abd7f9e605209ba9bbb37cb721f520a4d'
      AND schema_sha256='91953d10900afca209ca705befe4ad22674e3495bcc74fd67b536a60be39ed58'
  ) THEN
    RAISE EXCEPTION '0222-approval-dates-and-funding requires the 0221-replay-and-policy-owner ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0222-approval-dates-and-funding'
  ) THEN
    RAISE EXCEPTION '0222-approval-dates-and-funding is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0222-approval-dates-and-funding.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0222-approval-dates-and-funding',:'model_sha256',:'schema_sha256');

COMMIT;
