\echo 'Becomuna forward migration 0113-commerce-payment-reconciliation'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0112-commerce-payment-disputes'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='97560e274e132d6b2502a05d15b9f7254421bf4ec4a603f1934a1721ef7098fe'
  ) THEN
    RAISE EXCEPTION '0113-commerce-payment-reconciliation requires the 0112-commerce-payment-disputes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0113-commerce-payment-reconciliation'
  ) THEN
    RAISE EXCEPTION '0113-commerce-payment-reconciliation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0113-commerce-payment-reconciliation.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0113-commerce-payment-reconciliation',:'model_sha256',:'schema_sha256');

COMMIT;