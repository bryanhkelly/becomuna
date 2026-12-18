\echo 'Becomuna forward migration 0141-notification-web-push'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0140-class-announcements-and-alerts'
      AND model_sha256='56bced4d8b010dc5f9baf1315c131dfe83dcb5ca4263fa9f85de7821aab30d42'
      AND schema_sha256='7f1cbedee4fb98c9f56b5cedd598e6dd8e0fcb744dda1b3f311159328d80a1ab'
  ) THEN
    RAISE EXCEPTION '0141-notification-web-push requires the 0140-class-announcements-and-alerts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0141-notification-web-push'
  ) THEN
    RAISE EXCEPTION '0141-notification-web-push is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0141-notification-web-push.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0141-notification-web-push',:'model_sha256',:'schema_sha256');

COMMIT;