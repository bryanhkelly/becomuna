\echo 'Becomuna forward migration 0311-course-details'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0310-course-staff-files'
      AND model_sha256='b3a5f0f56ff29bfa98d1eb51f2870ff378f050ff4a2ac60186136acee684fd21'
      AND schema_sha256='d96031a0df0264a14b2cc052f0df55cdbccd342d43546f3980cfe9a895e78711'
  ) THEN
    RAISE EXCEPTION '0311-course-details requires the 0310-course-staff-files ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0311-course-details'
  ) THEN
    RAISE EXCEPTION '0311-course-details is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0311-course-details.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0311-course-details',:'model_sha256',:'schema_sha256');

COMMIT;
