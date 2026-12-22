\echo 'Becomuna forward migration 0168-native-media-enforcement'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0167-program-admission-pricing'
      AND model_sha256='d189cdeabb4609e9c62434b71de2ff38607601312c1aa4bad1d40d6386db11fd'
      AND schema_sha256='66af5daf3e865f352fb93476cc173498face2f980bf4044546aa23e1b2db947d'
  ) THEN
    RAISE EXCEPTION '0168-native-media-enforcement requires the 0167-program-admission-pricing ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0168-native-media-enforcement'
  ) THEN
    RAISE EXCEPTION '0168-native-media-enforcement is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0168-native-media-enforcement.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0168-native-media-enforcement',:'model_sha256',:'schema_sha256');

COMMIT;
