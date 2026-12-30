\echo 'Becomuna forward migration 0255-school-year-rollover'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0254-school-office-records'
      AND model_sha256='c3198a9d714f4a4b8477f53b5ace63fd77841eede9f14b4a384ba2c75a58d627'
      AND schema_sha256='c3058d7b73db2d1bb2df31ae4a6077d9726aabad511d8a2fc2ffdd3cc70041e7'
  ) THEN
    RAISE EXCEPTION '0255-school-year-rollover requires the 0254-school-office-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0255-school-year-rollover'
  ) THEN
    RAISE EXCEPTION '0255-school-year-rollover is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0255-school-year-rollover.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0255-school-year-rollover',:'model_sha256',:'schema_sha256');

COMMIT;
