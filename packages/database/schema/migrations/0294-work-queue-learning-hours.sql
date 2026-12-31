\echo 'Becomuna forward migration 0294-work-queue-learning-hours'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0293-workspace-items-by-grant'
      AND model_sha256='d79c1ffaa3371be77e7585a6d1df4e8d160a37de050d6116ad7d386fe5afe49a'
      AND schema_sha256='6d03c4a7c16c9d9fd0958e0b5fc2a3b2897a0cf2d6aa684d19bb21f19f841146'
  ) THEN
    RAISE EXCEPTION '0294-work-queue-learning-hours requires the 0293-workspace-items-by-grant ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0294-work-queue-learning-hours'
  ) THEN
    RAISE EXCEPTION '0294-work-queue-learning-hours is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0294-work-queue-learning-hours.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0294-work-queue-learning-hours',:'model_sha256',:'schema_sha256');

COMMIT;
