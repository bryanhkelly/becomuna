\echo 'Becomuna forward migration 0011-ws04-learning'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0010 row, apply the reviewed WS-04
-- restricted contracts, and record the forward artifact digest.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0010-commerce'
      AND model_sha256 = '0d9e1c6d0293c81a617f270911e61ec7eb09b148839b14f169a7718b03eb29f9'
      AND schema_sha256 = '6d8e3d1840a5a6e07276d829bdd5621fa455691cb8a7cf2dc6d4b899990ba470'
  ) THEN
    RAISE EXCEPTION '0011-ws04-learning requires the frozen 0010-commerce ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0011-ws04-learning'
  ) THEN
    RAISE EXCEPTION '0011-ws04-learning is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0011-ws04-learning.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0011-ws04-learning', :'model_sha256', :'schema_sha256');

COMMIT;
