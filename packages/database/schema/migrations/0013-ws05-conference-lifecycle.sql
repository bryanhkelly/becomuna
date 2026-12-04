\echo 'Becomuna forward migration 0013-ws05-conference-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0012-communications'
      AND model_sha256 = '0d9e1c6d0293c81a617f270911e61ec7eb09b148839b14f169a7718b03eb29f9'
      AND schema_sha256 = '597141fa7a7c048eb6fc2dcd2c0ff31df93f75399deaaea54b241e520069f041'
  ) THEN
    RAISE EXCEPTION '0013-ws05-conference-lifecycle requires frozen 0012-communications';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0013-ws05-conference-lifecycle'
  ) THEN
    RAISE EXCEPTION '0013-ws05-conference-lifecycle is already recorded';
  END IF;
END
$$;

\ir ../forward/0013-ws05-conference-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0013-ws05-conference-lifecycle', :'model_sha256', :'schema_sha256');

COMMIT;
