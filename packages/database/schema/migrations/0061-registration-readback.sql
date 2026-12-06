\echo 'Becomuna forward migration 0061-registration-readback'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0060-workspace-site-scope'
      AND model_sha256='3b289507b674db7afb1bc6a3b0ff599755a753e0adbace918a2faecc1eb5f272'
      AND schema_sha256='26d9dced0b963623dc8408d8460895ac98cce14b0d309454a3dd764bf3bbfee2'
  ) THEN
    RAISE EXCEPTION '0061-registration-readback requires the frozen 0060-workspace-site-scope ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0061-registration-readback'
  ) THEN
    RAISE EXCEPTION '0061-registration-readback is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0061-registration-readback.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0061-registration-readback',:'model_sha256',:'schema_sha256');

COMMIT;
