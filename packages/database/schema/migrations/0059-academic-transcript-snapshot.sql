\echo 'Becomuna forward migration 0059-academic-transcript-snapshot'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0058-enrollment-classroom-readback'
      AND model_sha256='3b289507b674db7afb1bc6a3b0ff599755a753e0adbace918a2faecc1eb5f272'
      AND schema_sha256='4b1a13d5034a71019e2116a46b5b7f93f340d2525fa717e36c7abd1f8f1dafcd'
  ) THEN
    RAISE EXCEPTION '0059-academic-transcript-snapshot requires the frozen 0058-enrollment-classroom-readback ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0059-academic-transcript-snapshot'
  ) THEN
    RAISE EXCEPTION '0059-academic-transcript-snapshot is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0059-academic-transcript-snapshot.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0059-academic-transcript-snapshot',:'model_sha256',:'schema_sha256');

COMMIT;
