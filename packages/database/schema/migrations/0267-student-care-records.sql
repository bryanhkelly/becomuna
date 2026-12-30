\echo 'Becomuna forward migration 0267-student-care-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0266-school-year-rollover'
      AND model_sha256='bf97737e2ad187fbdffdb99b629e5c9e27c606e7299c6baa8b7116c1b45fa133'
      AND schema_sha256='b5f0ec62b2aac5b5d1e80ddbb5aa87208322e2081a87e402261aef56f36b23ba'
  ) THEN
    RAISE EXCEPTION '0267-student-care-records requires the 0266-school-year-rollover ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0267-student-care-records'
  ) THEN
    RAISE EXCEPTION '0267-student-care-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0267-student-care-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0267-student-care-records',:'model_sha256',:'schema_sha256');

COMMIT;
