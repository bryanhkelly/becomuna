\echo 'Becomuna forward migration 0225-family-self-service'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0224-child-safety-workflows'
      AND model_sha256='b176dfff73e2743ca75e4935d3c7ecef6e542b9fe9f5d3183351d10484570827'
      AND schema_sha256='29dc14b030baabbd658d7d1a361971cbd0b2136504c0cc2faca439667642d102'
  ) THEN
    RAISE EXCEPTION '0225-family-self-service requires the 0224-child-safety-workflows ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0225-family-self-service'
  ) THEN
    RAISE EXCEPTION '0225-family-self-service is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0225-family-self-service.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0225-family-self-service',:'model_sha256',:'schema_sha256');

COMMIT;
