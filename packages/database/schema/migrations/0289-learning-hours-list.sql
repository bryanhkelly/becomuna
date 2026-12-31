\echo 'Becomuna forward migration 0289-learning-hours-list'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0288-work-queue-learning-hours'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='292040d431b583f164664c3611c8cd52daaa7b44183b62c7a213cc1303d82914'
  ) THEN
    RAISE EXCEPTION '0289-learning-hours-list requires the 0288-work-queue-learning-hours ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0289-learning-hours-list'
  ) THEN
    RAISE EXCEPTION '0289-learning-hours-list is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0289-learning-hours-list.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0289-learning-hours-list',:'model_sha256',:'schema_sha256');

COMMIT;
