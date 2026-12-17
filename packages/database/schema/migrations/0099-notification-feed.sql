\echo 'Becomuna forward migration 0099-notification-feed'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0114-public-organization-events'
      AND model_sha256='e76052ad75704c23cfbef396a661d3e10aed46e9cb8c728b2ed91380817732b2'
      AND schema_sha256='3385a7527edf6ccea5d28ee59c870d81f83d8b43f22b639b8ad3f38032d0a764'
  ) THEN
    RAISE EXCEPTION '0099-notification-feed requires the 0114-public-organization-events ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0099-notification-feed'
  ) THEN
    RAISE EXCEPTION '0099-notification-feed is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0099-notification-feed.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0099-notification-feed',:'model_sha256',:'schema_sha256');

COMMIT;