\echo 'Becomuna forward migration 0003-programs-enrollment'
\set ON_ERROR_STOP on

-- One transaction: refuse an existing row, apply the forward artifact, then record it.
-- The recorded schema digest is the sha256 of programs_enrollment.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0002-api-foundation'
  ) THEN
    RAISE EXCEPTION '0002-api-foundation is missing; refusing to apply 0003-programs-enrollment';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0003-programs-enrollment'
  ) THEN
    RAISE EXCEPTION '0003-programs-enrollment is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../programs_enrollment.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0003-programs-enrollment', :'model_sha256', :'schema_sha256');

COMMIT;
