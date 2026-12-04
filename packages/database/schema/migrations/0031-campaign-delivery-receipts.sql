\echo 'Becomuna forward migration 0031-campaign-delivery-receipts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0030-campaign-dispatch'
      AND model_sha256='61c52e9f7a543f3fd7c5f4eb0ee2df4c30df1da22a56ffb0b656a064ea3fa894'
      AND schema_sha256='a57289a88291d7d727e7eafb42a685595b1942aaeff05427fafedd2953f1c49e'
  ) THEN
    RAISE EXCEPTION '0031-campaign-delivery-receipts requires the frozen 0030-campaign-dispatch ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0031-campaign-delivery-receipts'
  ) THEN
    RAISE EXCEPTION '0031-campaign-delivery-receipts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0031-campaign-delivery-receipts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0031-campaign-delivery-receipts',:'model_sha256',:'schema_sha256');

COMMIT;
