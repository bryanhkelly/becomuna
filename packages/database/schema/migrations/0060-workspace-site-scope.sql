\echo 'Becomuna forward migration 0060-workspace-site-scope'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0059-academic-transcript-snapshot'
      AND model_sha256='3b289507b674db7afb1bc6a3b0ff599755a753e0adbace918a2faecc1eb5f272'
      AND schema_sha256='d5af22df944d9c6eda4a408b09a51e386b1ade07d64360f1fa0f43c9d0f9dd35'
  ) THEN
    RAISE EXCEPTION '0060-workspace-site-scope requires the frozen 0059-academic-transcript-snapshot ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0060-workspace-site-scope'
  ) THEN
    RAISE EXCEPTION '0060-workspace-site-scope is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0060-workspace-site-scope.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0060-workspace-site-scope',:'model_sha256',:'schema_sha256');

COMMIT;
