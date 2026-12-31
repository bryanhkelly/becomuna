\echo 'Becomuna forward migration 0293-course-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0292-session-staff-attendance'
      AND model_sha256='7c432cad879e6e47240b5bb81f1d647aaf27013e20639b64f9aa785630ad8796'
      AND schema_sha256='7afd3543f0f33d9a43e41ea71d2d031a745f232906b51a68b2e3e42d682b2992'
  ) THEN
    RAISE EXCEPTION '0293-course-records requires the 0292-session-staff-attendance ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0293-course-records'
  ) THEN
    RAISE EXCEPTION '0293-course-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0293-course-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0293-course-records',:'model_sha256',:'schema_sha256');

COMMIT;
