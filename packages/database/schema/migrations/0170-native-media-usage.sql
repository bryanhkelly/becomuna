\echo 'Becomuna forward migration 0170-native-media-usage'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0169-organization-event-meeting-participation'
      AND model_sha256='7aed977042953c934a709fd50de1da95acf362d91c1391fbe1706e927156b2cd'
      AND schema_sha256='2dbe10eaabd21cf000340f34845543ae2693ab695985797ef5d2e33a5e6b232d'
  ) THEN
    RAISE EXCEPTION '0170-native-media-usage requires the 0169-organization-event-meeting-participation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0170-native-media-usage'
  ) THEN
    RAISE EXCEPTION '0170-native-media-usage is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0170-native-media-usage.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0170-native-media-usage',:'model_sha256',:'schema_sha256');

COMMIT;
