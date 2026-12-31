\echo 'Becomuna forward migration 0309-course-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0308-session-staff-attendance'
      AND model_sha256='250cf66d2c82c12d4c72ea6681571c378a08bbc16cc30cf37ce253baaea2dccc'
      AND schema_sha256='2dea1e52ad93b550dcf6286c0e3e2f0c27eee2d356f95db0656e278d3bbb6f0f'
  ) THEN
    RAISE EXCEPTION '0309-course-records requires the 0308-session-staff-attendance ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0309-course-records'
  ) THEN
    RAISE EXCEPTION '0309-course-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0309-course-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0309-course-records',:'model_sha256',:'schema_sha256');

COMMIT;
