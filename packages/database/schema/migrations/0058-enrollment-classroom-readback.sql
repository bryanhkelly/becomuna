\echo 'Becomuna forward migration 0058-enrollment-classroom-readback'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0057-report-cards-credentials'
      AND model_sha256='3b289507b674db7afb1bc6a3b0ff599755a753e0adbace918a2faecc1eb5f272'
      AND schema_sha256='5904a8ceee5ee6cf264a8ddb94b8ca1d7a11311c31ab492e49feff7332ad62f8'
  ) THEN
    RAISE EXCEPTION '0058-enrollment-classroom-readback requires the frozen 0057-report-cards-credentials ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0058-enrollment-classroom-readback'
  ) THEN
    RAISE EXCEPTION '0058-enrollment-classroom-readback is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0058-enrollment-classroom-readback.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0058-enrollment-classroom-readback',:'model_sha256',:'schema_sha256');

COMMIT;
