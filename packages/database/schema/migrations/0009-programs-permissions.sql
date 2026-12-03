\echo 'Becomuna forward migration 0009-programs-permissions'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0008 row, apply this artifact, then record it.
-- The recorded schema digest is the sha256 of forward/0009-programs-permissions.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0008-programs-contracts'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = 'fd50f97b7f4e2fe36bfbdce62951812158950b6b0798062577691769f2a6aef0'
  ) THEN
    RAISE EXCEPTION '0009-programs-permissions requires the frozen 0008-programs-contracts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0009-programs-permissions'
  ) THEN
    RAISE EXCEPTION '0009-programs-permissions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0009-programs-permissions.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0009-programs-permissions', :'model_sha256', :'schema_sha256');

COMMIT;
