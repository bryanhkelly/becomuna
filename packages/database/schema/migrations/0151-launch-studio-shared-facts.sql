\echo 'Becomuna forward migration 0151-launch-studio-shared-facts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0150-my-people'
      AND model_sha256='0f4329cda06a1b76aba2708a407641d98e2a6bc84a0aa727c00a6f394b3b9d2b'
      AND schema_sha256='d90aac2f92c5ad588ede0fc51d3d3422e751daf3a550b47d944dd5756f72b664'
  ) THEN
    RAISE EXCEPTION '0151-launch-studio-shared-facts requires the 0150-my-people ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0151-launch-studio-shared-facts'
  ) THEN
    RAISE EXCEPTION '0151-launch-studio-shared-facts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0151-launch-studio-shared-facts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0151-launch-studio-shared-facts',:'model_sha256',:'schema_sha256');

COMMIT;
