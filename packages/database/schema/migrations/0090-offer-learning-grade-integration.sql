\echo 'Becomuna forward migration 0090-offer-learning-grade-integration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0089-instruction-session-activity-plan'
      AND model_sha256='256fa65b1ec04a79cb3c2c34c0a4f03ed5dd6e5729f7e109504f664c0307089b'
      AND schema_sha256='7b9700ab417654efc8d670e696c2035f921dbd31fbe6c655b99d211e2f023d4b'
  ) THEN
    RAISE EXCEPTION '0090-offer-learning-grade-integration requires the frozen 0089-instruction-session-activity-plan ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0090-offer-learning-grade-integration'
  ) THEN
    RAISE EXCEPTION '0090-offer-learning-grade-integration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0090-offer-learning-grade-integration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0090-offer-learning-grade-integration',:'model_sha256',:'schema_sha256');

COMMIT;