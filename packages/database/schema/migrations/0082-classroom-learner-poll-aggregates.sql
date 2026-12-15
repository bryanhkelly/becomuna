\echo 'Becomuna forward migration 0082-classroom-learner-poll-aggregates'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0081-learning-requirements-lifecycle'
      AND model_sha256='c236c60c970443bb76edc5cc7bd5e0e8816ca97ae2716f7de14b11f573e12b15'
      AND schema_sha256='1d4eb6ae77791c4375fa11c194e7ae4adb4f4ae3a42643cfea913a037eab3573'
  ) THEN
    RAISE EXCEPTION '0082-classroom-learner-poll-aggregates requires the frozen 0081-learning-requirements-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0082-classroom-learner-poll-aggregates'
  ) THEN
    RAISE EXCEPTION '0082-classroom-learner-poll-aggregates is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0082-classroom-learner-poll-aggregates.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0082-classroom-learner-poll-aggregates',:'model_sha256',:'schema_sha256');

COMMIT;