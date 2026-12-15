\echo 'Becomuna forward migration 0089-instruction-session-activity-plan'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0088-instruction-session-curriculum-plan'
      AND model_sha256='256fa65b1ec04a79cb3c2c34c0a4f03ed5dd6e5729f7e109504f664c0307089b'
      AND schema_sha256='bf71328e88d180fd5f25a0e0d2b72ca3a5c08e09f50aebb622ba5d82e39e129c'
  ) THEN
    RAISE EXCEPTION '0089-instruction-session-activity-plan requires the frozen 0088-instruction-session-curriculum-plan ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0089-instruction-session-activity-plan'
  ) THEN
    RAISE EXCEPTION '0089-instruction-session-activity-plan is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0089-instruction-session-activity-plan.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0089-instruction-session-activity-plan',:'model_sha256',:'schema_sha256');

COMMIT;