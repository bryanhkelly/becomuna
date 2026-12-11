\echo 'Becomuna forward migration 0067-knowledge-production'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0066-generation-execution-accounting'
      AND model_sha256='1283173e22a861bd9d1c7dac3006e603f377b3cc4a76f44e86948570cb8aa086'
      AND schema_sha256='5af39e639ecaf6fb136baed471a78a29be7d390c1d6f87cf60dfdcd180037513'
  ) THEN
    RAISE EXCEPTION '0067-knowledge-production requires the frozen 0066-generation-execution-accounting ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0067-knowledge-production'
  ) THEN
    RAISE EXCEPTION '0067-knowledge-production is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0067-knowledge-production.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0067-knowledge-production',:'model_sha256',:'schema_sha256');

COMMIT;
