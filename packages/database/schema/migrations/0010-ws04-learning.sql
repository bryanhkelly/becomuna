\echo 'Becomuna forward migration 0010-ws04-learning'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0009 row, apply the reviewed WS-04
-- restricted contracts, and record the forward artifact digest.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0009-programs-permissions'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '2ca781a810ec1e479c143de0c9bc1d2504d5769d38f916f32cb71405ade0a6a8'
  ) THEN
    RAISE EXCEPTION '0010-ws04-learning requires the frozen 0009-programs-permissions ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0010-ws04-learning'
  ) THEN
    RAISE EXCEPTION '0010-ws04-learning is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0010-ws04-learning.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0010-ws04-learning', :'model_sha256', :'schema_sha256');

COMMIT;
