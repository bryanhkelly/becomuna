\echo 'Becomuna forward migration 0185-curriculum-plan-content-kinds'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0184-site-launch-approval-reads'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='54674248e922977ef480e50131b02cec486439ab3e85369843026e6e87342643'
  ) THEN
    RAISE EXCEPTION '0185-curriculum-plan-content-kinds requires the 0184-site-launch-approval-reads ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0185-curriculum-plan-content-kinds'
  ) THEN
    RAISE EXCEPTION '0185-curriculum-plan-content-kinds is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0185-curriculum-plan-content-kinds.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0185-curriculum-plan-content-kinds',:'model_sha256',:'schema_sha256');

COMMIT;
