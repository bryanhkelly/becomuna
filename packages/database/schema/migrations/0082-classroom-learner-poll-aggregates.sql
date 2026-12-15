\echo 'Becomuna forward migration 0081-classroom-learner-poll-aggregates'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0080-admission-application-review'
      AND model_sha256='c236c60c970443bb76edc5cc7bd5e0e8816ca97ae2716f7de14b11f573e12b15'
      AND schema_sha256='04eafd89f0835eb7ce857d39c0919a073e8db76040c3364303ba02687c17ef12'
  ) THEN
    RAISE EXCEPTION '0081-classroom-learner-poll-aggregates requires the frozen 0080-admission-application-review ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0081-classroom-learner-poll-aggregates'
  ) THEN
    RAISE EXCEPTION '0081-classroom-learner-poll-aggregates is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0081-classroom-learner-poll-aggregates.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0081-classroom-learner-poll-aggregates',:'model_sha256',:'schema_sha256');

COMMIT;