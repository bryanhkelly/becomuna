\echo 'Becomuna forward migration 0169-organization-event-meeting-participation'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0168-native-media-enforcement'
      AND model_sha256='d50344f7238c110341636047fc755ce85710b431e40bd225f60d012ccebeca0b'
      AND schema_sha256='8211297487d6162e5daf924500dc3ccefd7e376d20ce00333564e5e7207b689d'
  ) THEN
    RAISE EXCEPTION '0169-organization-event-meeting-participation requires the 0168-native-media-enforcement ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0169-organization-event-meeting-participation'
  ) THEN
    RAISE EXCEPTION '0169-organization-event-meeting-participation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0169-organization-event-meeting-participation.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0169-organization-event-meeting-participation',:'model_sha256',:'schema_sha256');

COMMIT;
