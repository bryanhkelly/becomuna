\echo 'Becomuna forward migration 0300-registration-deadlines'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0299-institution-day-checks'
      AND model_sha256='91d6360ec5f192f4d3290928077c10779832b9ef0b1ccc94535d39f9546fae79'
      AND schema_sha256='821658227dbda7cd33eb0f93de865b437565879d247677383771c118d99ae94d'
  ) THEN
    RAISE EXCEPTION '0300-registration-deadlines requires the 0299-institution-day-checks ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0300-registration-deadlines'
  ) THEN
    RAISE EXCEPTION '0300-registration-deadlines is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0300-registration-deadlines.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0300-registration-deadlines',:'model_sha256',:'schema_sha256');

COMMIT;
