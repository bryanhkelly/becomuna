\echo 'Becomuna forward migration 0261-student-care-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0260-school-year-rollover'
      AND model_sha256='26a189ad2f385cadcc0aef2f02b041814b8ce23c340fa6c212d4876abe0da64c'
      AND schema_sha256='64c6e0d3b4766365fcb7032ff5771d0a94b6404c4ff203b481f2c28e0f492f7d'
  ) THEN
    RAISE EXCEPTION '0261-student-care-records requires the 0260-school-year-rollover ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0261-student-care-records'
  ) THEN
    RAISE EXCEPTION '0261-student-care-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0261-student-care-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0261-student-care-records',:'model_sha256',:'schema_sha256');

COMMIT;
