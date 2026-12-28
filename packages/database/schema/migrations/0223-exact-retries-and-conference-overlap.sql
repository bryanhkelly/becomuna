\echo 'Becomuna forward migration 0223-exact-retries-and-conference-overlap'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0222-approval-dates-and-funding'
      AND model_sha256='0e63945b829efc1493fd92f757725d6abd7f9e605209ba9bbb37cb721f520a4d'
      AND schema_sha256='2827336390c896bf0cba47accde1f5226340e603a84699387d8dacece6896727'
  ) THEN
    RAISE EXCEPTION '0223-exact-retries-and-conference-overlap requires the 0222-approval-dates-and-funding ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0223-exact-retries-and-conference-overlap'
  ) THEN
    RAISE EXCEPTION '0223-exact-retries-and-conference-overlap is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0223-exact-retries-and-conference-overlap.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0223-exact-retries-and-conference-overlap',:'model_sha256',:'schema_sha256');

COMMIT;
