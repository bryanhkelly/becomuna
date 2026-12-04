\echo 'Becomuna forward migration 0026-campaign-eligibility-alignment'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0025-native-curriculum-manifest'
      AND model_sha256='d1a9024f0f43915bccc9e4cf79b9b1690cda0c279fcbd17effe529d98d84e1d7'
      AND schema_sha256='fd30e2aab4358dc20d75f031e7e5f965bf5951f4ee254624c870ce837f56491a'
  ) THEN
    RAISE EXCEPTION '0026-campaign-eligibility-alignment requires the frozen 0025-native-curriculum-manifest ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0026-campaign-eligibility-alignment'
  ) THEN
    RAISE EXCEPTION '0026-campaign-eligibility-alignment is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0026-campaign-eligibility-alignment.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0026-campaign-eligibility-alignment',:'model_sha256',:'schema_sha256');

COMMIT;
