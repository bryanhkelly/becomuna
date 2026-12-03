\echo 'Becomuna forward migration 0007-programs-integrity'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0006 row, apply this artifact, then record it.
-- The recorded schema digest is the sha256 of forward/0007-programs-integrity.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0006-programs-enrollment'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = 'ea86c0d69b577726309754988a8a18104de8a5065fc4a8c92d474067673af673'
  ) THEN
    RAISE EXCEPTION '0007-programs-integrity requires the frozen 0006-programs-enrollment ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0007-programs-integrity'
  ) THEN
    RAISE EXCEPTION '0007-programs-integrity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0007-programs-integrity.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0007-programs-integrity', :'model_sha256', :'schema_sha256');

COMMIT;
