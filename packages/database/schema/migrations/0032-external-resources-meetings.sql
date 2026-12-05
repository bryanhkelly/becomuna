\echo 'Becomuna forward migration 0032-external-resources-meetings'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0031-campaign-delivery-receipts'
      AND model_sha256='61c52e9f7a543f3fd7c5f4eb0ee2df4c30df1da22a56ffb0b656a064ea3fa894'
      AND schema_sha256='db62c79ec9d51bc7b57d06cebb6e2cea70e8738e4507446b0a7eeda1d45ab9b7'
  ) THEN
    RAISE EXCEPTION '0032-external-resources-meetings requires the frozen 0031-campaign-delivery-receipts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0032-external-resources-meetings'
  ) THEN
    RAISE EXCEPTION '0032-external-resources-meetings is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0032-external-resources-meetings.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0032-external-resources-meetings',:'model_sha256',:'schema_sha256');

COMMIT;
