\echo 'Becomuna forward migration 0224-child-safety-workflows'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0223-exact-retries-and-conference-overlap'
      AND model_sha256='0e63945b829efc1493fd92f757725d6abd7f9e605209ba9bbb37cb721f520a4d'
      AND schema_sha256='cd2de16b85b34ab890d7b417c77a35f8db08a1e8aaa3db9c32886a05e0824dff'
  ) THEN
    RAISE EXCEPTION '0224-child-safety-workflows requires the 0223-exact-retries-and-conference-overlap ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0224-child-safety-workflows'
  ) THEN
    RAISE EXCEPTION '0224-child-safety-workflows is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0224-child-safety-workflows.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0224-child-safety-workflows',:'model_sha256',:'schema_sha256');

COMMIT;
