\echo 'Becomuna forward migration 0295-learning-hours-list'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0294-work-queue-learning-hours'
      AND model_sha256='d79c1ffaa3371be77e7585a6d1df4e8d160a37de050d6116ad7d386fe5afe49a'
      AND schema_sha256='c7f1729d1fe515e8d99516f309f988c6f8d5dededbac4e60c4ef721c506a4b7c'
  ) THEN
    RAISE EXCEPTION '0295-learning-hours-list requires the 0294-work-queue-learning-hours ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0295-learning-hours-list'
  ) THEN
    RAISE EXCEPTION '0295-learning-hours-list is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0295-learning-hours-list.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0295-learning-hours-list',:'model_sha256',:'schema_sha256');

COMMIT;
