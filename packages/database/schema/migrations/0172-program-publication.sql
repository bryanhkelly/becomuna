\echo 'Becomuna forward migration 0172-program-publication'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0171-native-media-recording-and-appointments'
      AND model_sha256='440e14647e2ea7a76e13e7058e3ecca7dd357510c1f06138285f9daf7575856e'
      AND schema_sha256='d66e7ffa4f69a3c774df8e924cdf41057caf00ba828c9d13c05e1d75c49523fd'
  ) THEN
    RAISE EXCEPTION '0172-program-publication requires the 0171-native-media-recording-and-appointments ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0172-program-publication'
  ) THEN
    RAISE EXCEPTION '0172-program-publication is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0172-program-publication.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0172-program-publication',:'model_sha256',:'schema_sha256');

COMMIT;
