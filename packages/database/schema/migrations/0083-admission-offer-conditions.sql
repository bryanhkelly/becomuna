\echo 'Becomuna forward migration 0082-admission-offer-conditions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0081-learning-requirements-lifecycle'
      AND model_sha256='c236c60c970443bb76edc5cc7bd5e0e8816ca97ae2716f7de14b11f573e12b15'
      AND schema_sha256='ea8c89fe0e82f6b7a37068b1b945d1d7c72f87a861d6cb17f73cc57aee018e08'
  ) THEN
    RAISE EXCEPTION '0082-admission-offer-conditions requires the frozen 0081-learning-requirements-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0082-admission-offer-conditions'
  ) THEN
    RAISE EXCEPTION '0082-admission-offer-conditions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0082-admission-offer-conditions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0082-admission-offer-conditions',:'model_sha256',:'schema_sha256');

COMMIT;