\echo 'Becomuna forward migration 0087-learning-requirement-lifecycle-integration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0086-classroom-presentation-pairing'
      AND model_sha256='525e6d242c58780f09fbf1653398db237ec94f998dc4420cffe73aee338d71c9'
      AND schema_sha256='fa6c4e3a9d08cdf2ee7fbff6a7f3942513b976e9ded285205dba01320ab5cfce'
  ) THEN
    RAISE EXCEPTION '0087-learning-requirement-lifecycle-integration requires the frozen 0086-classroom-presentation-pairing ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0087-learning-requirement-lifecycle-integration'
  ) THEN
    RAISE EXCEPTION '0087-learning-requirement-lifecycle-integration is already recorded; refusing to execute it again';
  END IF;
END $$;

\ir ../candidates/learning-requirement-provision-core.sql
\ir ../candidates/learning-requirements-lifecycle.sql
\ir ../candidates/enrollment-learning-requirement-provision.sql
\ir ../candidates/learner-requirement-outcome-reconciliation.sql
\ir ../candidates/ensure-program-enrollment-learning-provision.sql
\ir ../candidates/record-class-completion-learning-reconcile.sql

COMMIT;