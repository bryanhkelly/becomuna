\echo 'Becomuna forward migration 0125-commerce-dispute-aware-payouts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0124-organization-person-record'
      AND model_sha256='b4dc99cb2a4d0f6bfae73505c2897c2dbe95a48940c4ae79a94c84b68e3cbd5c'
      AND schema_sha256='f264fcb4f3d90fce8efcc989fac9e26417483aff7bdf645ab4b0a6420d7a4ef0'
  ) THEN
    RAISE EXCEPTION '0125-commerce-dispute-aware-payouts requires the 0124-organization-person-record ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0125-commerce-dispute-aware-payouts'
  ) THEN
    RAISE EXCEPTION '0125-commerce-dispute-aware-payouts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0125-commerce-dispute-aware-payouts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0125-commerce-dispute-aware-payouts',:'model_sha256',:'schema_sha256');

COMMIT;