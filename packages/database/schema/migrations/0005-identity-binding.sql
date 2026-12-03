\echo 'Becomuna forward migration 0005-identity-binding'
\set ON_ERROR_STOP on

-- One transaction: require the deployed 0004 row, replace the binding functions, then record 0005.
-- The recorded schema digest is the sha256 of forward/0005-identity-binding.sql.
-- 0004-identity-organizations is not executed again.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0004-identity-organizations'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '0763d8497f9c1c70cabb5b621d63879491fcb77fd48fe56e57f68287d4913653'
  ) THEN
    RAISE EXCEPTION '0005-identity-binding requires the deployed 0004-identity-organizations ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0005-identity-binding'
  ) THEN
    RAISE EXCEPTION '0005-identity-binding is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0005-identity-binding.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0005-identity-binding', :'model_sha256', :'schema_sha256');

COMMIT;
