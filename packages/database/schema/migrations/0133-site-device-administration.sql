\echo 'Becomuna forward migration 0133-site-device-administration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0132-native-livekit-media'
      AND model_sha256='bce8c884c02ddff1280835bad0f8ab55fe3e39f6be45cb852f6dbf3a3366f90e'
      AND schema_sha256='a260da212348fc93c063fdc34f823868bcad240aeb5ef4ceb1d33222de005a13'
  ) THEN
    RAISE EXCEPTION '0133-site-device-administration requires the 0132-native-livekit-media ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0133-site-device-administration'
  ) THEN
    RAISE EXCEPTION '0133-site-device-administration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0133-site-device-administration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0133-site-device-administration',:'model_sha256',:'schema_sha256');

COMMIT;
