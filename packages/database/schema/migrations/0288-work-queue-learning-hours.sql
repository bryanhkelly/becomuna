\echo 'Becomuna forward migration 0288-work-queue-learning-hours'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0287-workspace-items-by-grant'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='b2e1099548903bdc619f6ce15363a5168bdd1b06a2ff0e7adbf3cb4631be1caa'
  ) THEN
    RAISE EXCEPTION '0288-work-queue-learning-hours requires the 0287-workspace-items-by-grant ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0288-work-queue-learning-hours'
  ) THEN
    RAISE EXCEPTION '0288-work-queue-learning-hours is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0288-work-queue-learning-hours.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0288-work-queue-learning-hours',:'model_sha256',:'schema_sha256');

COMMIT;
