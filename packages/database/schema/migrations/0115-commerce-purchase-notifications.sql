\echo 'Becomuna forward migration 0115-commerce-purchase-notifications'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0114-calendar-notifications'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='414b3cbe728cf56300069fc5069bb1cded990ef1fe3fa589250e992a48cd3cf0'
  ) THEN
    RAISE EXCEPTION '0115-commerce-purchase-notifications requires the 0114-calendar-notifications ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0115-commerce-purchase-notifications'
  ) THEN
    RAISE EXCEPTION '0115-commerce-purchase-notifications is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0115-commerce-purchase-notifications.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0115-commerce-purchase-notifications',:'model_sha256',:'schema_sha256');

COMMIT;