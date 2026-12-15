\echo 'Becomuna forward migration 0088-instruction-session-curriculum-plan'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0087-learning-requirement-lifecycle-integration'
      AND model_sha256='256fa65b1ec04a79cb3c2c34c0a4f03ed5dd6e5729f7e109504f664c0307089b'
      AND schema_sha256='2462f2a906ff1fe24460976d915c4f49dfd1e4648eef930537dd52ef578c423d'
  ) THEN
    RAISE EXCEPTION '0088-instruction-session-curriculum-plan requires the frozen 0087-learning-requirement-lifecycle-integration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0088-instruction-session-curriculum-plan'
  ) THEN
    RAISE EXCEPTION '0088-instruction-session-curriculum-plan is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0088-instruction-session-curriculum-plan.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0088-instruction-session-curriculum-plan',:'model_sha256',:'schema_sha256');

COMMIT;