\echo 'Becomuna forward migration 0240-message-inbox'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0239-graduation-and-official-records'
      AND model_sha256='cd6d5b189af86092acdbef2862834f236c900466e2f36dbe47b79369110c0549'
      AND schema_sha256='2856f5e2ab47d32066006ef9505a25f48c665efc4cd172586b100e652820e68e'
  ) THEN
    RAISE EXCEPTION '0240-message-inbox requires the 0239-graduation-and-official-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0240-message-inbox'
  ) THEN
    RAISE EXCEPTION '0240-message-inbox is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0240-message-inbox.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0240-message-inbox',:'model_sha256',:'schema_sha256');

COMMIT;
