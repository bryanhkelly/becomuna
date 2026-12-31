\echo 'Becomuna forward migration 0289-curriculum-purchase-refunds'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0288-program-pathways'
      AND model_sha256='384c0dde34fb2afb161f6c456ca81f7c5208de05ecc914a02c92378660996612'
      AND schema_sha256='0de358836749a0652976a99544f3c001bbbfb411f5ef51418bde941380266fef'
  ) THEN
    RAISE EXCEPTION '0289-curriculum-purchase-refunds requires the 0288-program-pathways ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0289-curriculum-purchase-refunds'
  ) THEN
    RAISE EXCEPTION '0289-curriculum-purchase-refunds is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0289-curriculum-purchase-refunds.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0289-curriculum-purchase-refunds',:'model_sha256',:'schema_sha256');

COMMIT;
