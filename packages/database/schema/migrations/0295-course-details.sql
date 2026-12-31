\echo 'Becomuna forward migration 0295-course-details'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0294-course-staff-files'
      AND model_sha256='7c432cad879e6e47240b5bb81f1d647aaf27013e20639b64f9aa785630ad8796'
      AND schema_sha256='c74b030e14069605041dfbbf2c2349e97166b95d2b95cc16d986be2267674767'
  ) THEN
    RAISE EXCEPTION '0295-course-details requires the 0294-course-staff-files ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0295-course-details'
  ) THEN
    RAISE EXCEPTION '0295-course-details is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0295-course-details.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0295-course-details',:'model_sha256',:'schema_sha256');

COMMIT;
