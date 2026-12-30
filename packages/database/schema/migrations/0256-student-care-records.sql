\echo 'Becomuna forward migration 0256-student-care-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0255-school-year-rollover'
      AND model_sha256='c71cca3b01a239b3eb8fdc6b5c3a87476b7ef095b913bf7edf59a6c44ac6d92a'
      AND schema_sha256='64c6e0d3b4766365fcb7032ff5771d0a94b6404c4ff203b481f2c28e0f492f7d'
  ) THEN
    RAISE EXCEPTION '0256-student-care-records requires the 0255-school-year-rollover ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0256-student-care-records'
  ) THEN
    RAISE EXCEPTION '0256-student-care-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0256-student-care-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0256-student-care-records',:'model_sha256',:'schema_sha256');

COMMIT;
