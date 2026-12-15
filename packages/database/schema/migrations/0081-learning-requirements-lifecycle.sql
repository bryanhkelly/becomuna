\echo 'Becomuna forward migration 0081-learning-requirements-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0080-admission-application-review'
      AND model_sha256='c236c60c970443bb76edc5cc7bd5e0e8816ca97ae2716f7de14b11f573e12b15'
      AND schema_sha256='7585e8f078f159d0379be8b72f17fa02caf894d37d3b3e735d3d5f1bf61c10c8'
  ) THEN
    RAISE EXCEPTION '0081-learning-requirements-lifecycle requires the frozen 0080-admission-application-review ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0081-learning-requirements-lifecycle'
  ) THEN
    RAISE EXCEPTION '0081-learning-requirements-lifecycle is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0081-learning-requirements-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0081-learning-requirements-lifecycle',:'model_sha256',:'schema_sha256');

COMMIT;