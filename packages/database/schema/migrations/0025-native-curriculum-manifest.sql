\echo 'Becomuna forward migration 0025-native-curriculum-manifest'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0024-file-maintenance-authority'
      AND model_sha256='d1a9024f0f43915bccc9e4cf79b9b1690cda0c279fcbd17effe529d98d84e1d7'
      AND schema_sha256='987d364bcd95b1262311ea560106169543316112600ae2659d4cb354466427e0'
  ) THEN
    RAISE EXCEPTION '0025-native-curriculum-manifest requires the frozen 0024-file-maintenance-authority ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0025-native-curriculum-manifest'
  ) THEN
    RAISE EXCEPTION '0025-native-curriculum-manifest is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0025-native-curriculum-manifest.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0025-native-curriculum-manifest',:'model_sha256',:'schema_sha256');

COMMIT;
