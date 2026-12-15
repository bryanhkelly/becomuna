\echo 'Becomuna forward migration 0083-admission-offer-conditions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0082-classroom-learner-poll-aggregates'
      AND model_sha256='c236c60c970443bb76edc5cc7bd5e0e8816ca97ae2716f7de14b11f573e12b15'
      AND schema_sha256='39de476dc6f6ac1f92b94a778289841d26bceb1ababbe9cf1ddd9c8c9685b3b4'
  ) THEN
    RAISE EXCEPTION '0083-admission-offer-conditions requires the frozen 0082-classroom-learner-poll-aggregates ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0083-admission-offer-conditions'
  ) THEN
    RAISE EXCEPTION '0083-admission-offer-conditions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0083-admission-offer-conditions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0083-admission-offer-conditions',:'model_sha256',:'schema_sha256');

COMMIT;