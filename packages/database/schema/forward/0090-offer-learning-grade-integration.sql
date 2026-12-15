\echo 'Becomuna forward migration 0090-offer-learning-grade-integration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0089-instruction-session-activity-plan'
      AND model_sha256='256fa65b1ec04a79cb3c2c34c0a4f03ed5dd6e5729f7e109504f664c0307089b'
      AND schema_sha256='e44b855d966f1e087fccce16d8c1862eb9dddcf8453109bd9b984180e18415b9'
  ) THEN
    RAISE EXCEPTION '0090-offer-learning-grade-integration requires the frozen 0089-instruction-session-activity-plan ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0090-offer-learning-grade-integration'
  ) THEN
    RAISE EXCEPTION '0090-offer-learning-grade-integration is already recorded; refusing to execute it again';
  END IF;
END $$;

\ir ../candidates/admission-offer-condition-learning-link.sql
\ir ../candidates/admission-offer-conditions.sql
\ir ../candidates/learner-requirement-outcome-reconciliation.sql
\ir ../candidates/learning-requirements-lifecycle.sql
\ir ../candidates/finalize-teacher-period-grade-learning-reconcile.sql

COMMIT;