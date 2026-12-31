\echo 'Becomuna forward migration 0310-course-staff-files'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0309-course-records'
      AND model_sha256='97965c0aed15c74b586fd0134eb4b05080f924d2045e5b7d2a182d3091fd7afb'
      AND schema_sha256='716617c1a6b662b9e74a24482b4fa76327ac28266782d94c83104c4028551c6c'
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
