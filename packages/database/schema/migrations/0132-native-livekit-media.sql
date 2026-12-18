\echo 'Becomuna forward migration 0132-native-livekit-media'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0131-curriculum-purchase-readback'
      AND model_sha256='9e8590383003b6b8fc966a6e18a33ccec6efe6f39d41b015af1f4615662b6d65'
      AND schema_sha256='2b62602a7c842fabd8af9ad03343c2a7b44147cf01fcf97e2b5bab9a4e4b29a1'
  ) THEN
    RAISE EXCEPTION '0132-native-livekit-media requires the 0131-curriculum-purchase-readback ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0132-native-livekit-media'
  ) THEN
    RAISE EXCEPTION '0132-native-livekit-media is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0132-native-livekit-media.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0132-native-livekit-media',:'model_sha256',:'schema_sha256');

COMMIT;
