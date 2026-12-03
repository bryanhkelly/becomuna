\echo 'Becomuna forward migration 0003-request-context'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0002 row, apply this artifact, then record it.
-- The recorded schema digest is the sha256 of forward/0003-request-context.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0002-api-foundation'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059'
  ) THEN
    RAISE EXCEPTION '0003-request-context requires the frozen 0002-api-foundation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0003-request-context'
  ) THEN
    RAISE EXCEPTION '0003-request-context is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0003-request-context.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0003-request-context', :'model_sha256', :'schema_sha256');

COMMIT;
