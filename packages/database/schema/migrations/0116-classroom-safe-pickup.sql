\echo 'Becomuna forward migration 0116-classroom-safe-pickup'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0115-commerce-purchase-notifications'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='f797433ab00b0c70eb853b9fe9f2c978a7567f16dd8cd055dc12d952ea3961a8'
  ) THEN
    RAISE EXCEPTION '0116-classroom-safe-pickup requires the 0115-commerce-purchase-notifications ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0116-classroom-safe-pickup'
  ) THEN
    RAISE EXCEPTION '0116-classroom-safe-pickup is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0116-classroom-safe-pickup.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0116-classroom-safe-pickup',:'model_sha256',:'schema_sha256');

COMMIT;