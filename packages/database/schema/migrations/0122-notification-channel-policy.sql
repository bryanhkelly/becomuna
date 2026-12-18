\echo 'Becomuna forward migration 0122-notification-channel-policy'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0121-commerce-seller-payouts'
      AND model_sha256='b4dc99cb2a4d0f6bfae73505c2897c2dbe95a48940c4ae79a94c84b68e3cbd5c'
      AND schema_sha256='b58c421b87d4529b0935e8c82762987a80c1bd57beeb037d47e92a81b2036fc3'
  ) THEN
    RAISE EXCEPTION '0122-notification-channel-policy requires the 0121-commerce-seller-payouts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0122-notification-channel-policy'
  ) THEN
    RAISE EXCEPTION '0122-notification-channel-policy is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0122-notification-channel-policy.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0122-notification-channel-policy',:'model_sha256',:'schema_sha256');

COMMIT;