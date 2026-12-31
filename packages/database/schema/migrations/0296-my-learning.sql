\echo 'Becomuna forward migration 0296-my-learning'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0295-learning-hours-list'
      AND model_sha256='d79c1ffaa3371be77e7585a6d1df4e8d160a37de050d6116ad7d386fe5afe49a'
      AND schema_sha256='6e6220d6d279d6c6758be942949ad1d446b2136d57217ca875df7685a3280b0f'
  ) THEN
    RAISE EXCEPTION '0296-my-learning requires the 0295-learning-hours-list ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0296-my-learning'
  ) THEN
    RAISE EXCEPTION '0296-my-learning is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0296-my-learning.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0296-my-learning',:'model_sha256',:'schema_sha256');

COMMIT;
