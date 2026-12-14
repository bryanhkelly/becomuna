\echo 'Becomuna forward migration 0069-site-operational-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0067-knowledge-production'
      AND model_sha256='3440962b8bcae491e481db1bd9bec6f99af54694a6342780427e40c4141bdbf5'
      AND schema_sha256='518b4819b3ca206ee226025c80e374cca06675a93552672b62767be788b47b65'
  ) THEN
    RAISE EXCEPTION '0069-site-operational-lifecycle requires the frozen 0067-knowledge-production ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0069-site-operational-lifecycle'
  ) THEN
    RAISE EXCEPTION '0069-site-operational-lifecycle is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0069-site-operational-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0069-site-operational-lifecycle',:'model_sha256',:'schema_sha256');

COMMIT;
