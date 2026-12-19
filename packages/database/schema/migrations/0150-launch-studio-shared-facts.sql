\echo 'Becomuna forward migration 0150-launch-studio-shared-facts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0149-people-circles'
      AND model_sha256='0f4329cda06a1b76aba2708a407641d98e2a6bc84a0aa727c00a6f394b3b9d2b'
      AND schema_sha256='139e2c3cd8a388628cae81c2f4f8f533115b72bf341ac573e13f55ea1fa1b2b5'
  ) THEN
    RAISE EXCEPTION '0150-launch-studio-shared-facts requires the 0149-people-circles ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0150-launch-studio-shared-facts'
  ) THEN
    RAISE EXCEPTION '0150-launch-studio-shared-facts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0150-launch-studio-shared-facts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0150-launch-studio-shared-facts',:'model_sha256',:'schema_sha256');

COMMIT;
