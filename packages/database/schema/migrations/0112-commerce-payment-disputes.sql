\echo 'Becomuna forward migration 0112-commerce-payment-disputes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0111-product-activity-retention'
      AND model_sha256='5d3788dc48695ed18105bd67fa3b6231bf9b4e903fcc35404f20bf09cc3e9ec6'
      AND schema_sha256='8447b3fd72bc602642794d74ec7c840a404b5043febcd5b898f39319109dd95c'
  ) THEN
    RAISE EXCEPTION '0112-commerce-payment-disputes requires the 0111-product-activity-retention ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0112-commerce-payment-disputes'
  ) THEN
    RAISE EXCEPTION '0112-commerce-payment-disputes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0112-commerce-payment-disputes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0112-commerce-payment-disputes',:'model_sha256',:'schema_sha256');

COMMIT;