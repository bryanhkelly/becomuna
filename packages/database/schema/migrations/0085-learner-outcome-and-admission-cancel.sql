\echo 'Becomuna forward migration 0085-learner-outcome-and-admission-cancel'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0084-enrollment-learning-requirement-provision'
      AND model_sha256='525e6d242c58780f09fbf1653398db237ec94f998dc4420cffe73aee338d71c9'
      AND schema_sha256='4d6ae0583e6deee51d0ff0e1d39c2742ed1afb40348cd45a6678b04dbdf40ada'
  ) THEN
    RAISE EXCEPTION '0085-learner-outcome-and-admission-cancel requires the frozen 0084-enrollment-learning-requirement-provision ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0085-learner-outcome-and-admission-cancel'
  ) THEN
    RAISE EXCEPTION '0085-learner-outcome-and-admission-cancel is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0085-learner-outcome-and-admission-cancel.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0085-learner-outcome-and-admission-cancel',:'model_sha256',:'schema_sha256');

COMMIT;