\echo 'Becomuna forward migration 0104-product-activity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0103-classroom-adult-departure'
      AND model_sha256='e76052ad75704c23cfbef396a661d3e10aed46e9cb8c728b2ed91380817732b2'
      AND schema_sha256='14aa47ea32959e75b850ddcf7bb8227cc7a93e0cb7b88dd9bca53e98653e7d99'
  ) THEN
    RAISE EXCEPTION '0104-product-activity requires the 0103-classroom-adult-departure ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0104-product-activity'
  ) THEN
    RAISE EXCEPTION '0104-product-activity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0104-product-activity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0104-product-activity',:'model_sha256',:'schema_sha256');

COMMIT;
