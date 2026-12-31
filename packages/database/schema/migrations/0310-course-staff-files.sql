\echo 'Becomuna forward migration 0310-course-staff-files'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0309-course-records'
      AND model_sha256='88c059913ea072483d38d8ac3ec8c79409578ffd7d0d2fc72a681378047fb987'
      AND schema_sha256='4f2bb3c7e5f61e8e999266ba39a3c3facf99946e4e6de56e7ed30e5ccad6617b'
  ) THEN
    RAISE EXCEPTION '0310-course-staff-files requires the 0309-course-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0310-course-staff-files'
  ) THEN
    RAISE EXCEPTION '0310-course-staff-files is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0310-course-staff-files.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0310-course-staff-files',:'model_sha256',:'schema_sha256');

COMMIT;
