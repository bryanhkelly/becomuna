\echo 'Becomuna forward migration 0012-communications'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0011-ws04-learning'
      AND model_sha256 = '0d9e1c6d0293c81a617f270911e61ec7eb09b148839b14f169a7718b03eb29f9'
      AND schema_sha256 = '70db9b97dc192df65a88ac3658c0558d81e0b861fac1b00082f0ee14fd7a4327'
  ) THEN
    RAISE EXCEPTION '0012-communications requires the frozen 0011-ws04-learning ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0012-communications'
  ) THEN
    RAISE EXCEPTION '0012-communications is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0012-communications.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0012-communications', :'model_sha256', :'schema_sha256');

COMMIT;
