\echo 'Becomuna forward migration 0140-class-announcements-and-alerts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0139-notification-delivery-controls'
      AND model_sha256='7937a289edcbe67e07b7d39fb971155be954e0e694172a4ffa6cecadd2a66250'
      AND schema_sha256='0b3600ffb9ab6bbfb433c4f4843a8033c95bd053b3279ec86f22517b68747ee5'
  ) THEN
    RAISE EXCEPTION '0140-class-announcements-and-alerts requires the 0139-notification-delivery-controls ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0140-class-announcements-and-alerts'
  ) THEN
    RAISE EXCEPTION '0140-class-announcements-and-alerts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0140-class-announcements-and-alerts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0140-class-announcements-and-alerts',:'model_sha256',:'schema_sha256');

COMMIT;