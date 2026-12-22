\echo 'Becomuna forward migration 0171-native-media-recording-and-appointments'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0170-native-media-usage'
      AND model_sha256='440e14647e2ea7a76e13e7058e3ecca7dd357510c1f06138285f9daf7575856e'
      AND schema_sha256='015989dfce80e418ab7e63c579c5c6bcdf1a6416eaa6fa70894c6c7787074cb6'
  ) THEN
    RAISE EXCEPTION '0171-native-media-recording-and-appointments requires the 0170-native-media-usage ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0171-native-media-recording-and-appointments'
  ) THEN
    RAISE EXCEPTION '0171-native-media-recording-and-appointments is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0171-native-media-recording-and-appointments.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0171-native-media-recording-and-appointments',:'model_sha256',:'schema_sha256');

COMMIT;
