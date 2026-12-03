\echo 'Becomuna forward migration 0006-programs-enrollment'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0004 row, apply this artifact, then record it.
-- The recorded schema digest is the sha256 of forward/0006-programs-enrollment.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0005-identity-binding'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '418b6c3efdc3036f94ad715c13f3adf8c0ce6e4a58d4a241f7a1d292a86445d1'
  ) THEN
    RAISE EXCEPTION '0006-programs-enrollment requires the frozen 0005-identity-binding ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0006-programs-enrollment'
  ) THEN
    RAISE EXCEPTION '0006-programs-enrollment is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0006-programs-enrollment.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0006-programs-enrollment', :'model_sha256', :'schema_sha256');

COMMIT;
