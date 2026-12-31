\echo 'Becomuna forward migration 0294-course-staff-files'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0293-course-records'
      AND model_sha256='7c432cad879e6e47240b5bb81f1d647aaf27013e20639b64f9aa785630ad8796'
      AND schema_sha256='e8ed8b42c6454b64057606c8172655d2e4af6525a2b97983786fc0c2d938533f'
  ) THEN
    RAISE EXCEPTION '0294-course-staff-files requires the 0293-course-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0294-course-staff-files'
  ) THEN
    RAISE EXCEPTION '0294-course-staff-files is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0294-course-staff-files.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0294-course-staff-files',:'model_sha256',:'schema_sha256');

COMMIT;
