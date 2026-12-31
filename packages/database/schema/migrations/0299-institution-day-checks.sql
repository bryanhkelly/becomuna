\echo 'Becomuna forward migration 0299-institution-day-checks'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0298-class-session-patterns'
      AND model_sha256='91d6360ec5f192f4d3290928077c10779832b9ef0b1ccc94535d39f9546fae79'
      AND schema_sha256='e6a60ed2e331316c41bfcb4e6a5af55fc87738d1d28bf86144bf294ab3d23f04'
  ) THEN
    RAISE EXCEPTION '0299-institution-day-checks requires the 0298-class-session-patterns ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0299-institution-day-checks'
  ) THEN
    RAISE EXCEPTION '0299-institution-day-checks is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0299-institution-day-checks.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0299-institution-day-checks',:'model_sha256',:'schema_sha256');

COMMIT;
