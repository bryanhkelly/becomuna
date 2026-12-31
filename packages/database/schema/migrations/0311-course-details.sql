\echo 'Becomuna forward migration 0311-course-details'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0310-course-staff-files'
      AND model_sha256='88c059913ea072483d38d8ac3ec8c79409578ffd7d0d2fc72a681378047fb987'
      AND schema_sha256='45910aa1748235e2acfbecffbbd8e55bdfe2c7026ba98a737f2520b3f73e1a50'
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
