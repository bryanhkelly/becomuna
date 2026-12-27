\echo 'Becomuna forward migration 0203-site-approval-covers-programs'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0202-site-leader-self-approval'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='bf13710eab417344e1f868f5d86a295f3cc9b955ba1ad65f6584eb4a18236844'
  ) THEN
    RAISE EXCEPTION '0203-site-approval-covers-programs requires the 0202-site-leader-self-approval ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0203-site-approval-covers-programs'
  ) THEN
    RAISE EXCEPTION '0203-site-approval-covers-programs is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0203-site-approval-covers-programs.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0203-site-approval-covers-programs',:'model_sha256',:'schema_sha256');

COMMIT;
