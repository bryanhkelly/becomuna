\echo 'Becomuna forward migration 0008-programs-contracts'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0007 row, apply this artifact, then record it.
-- The recorded schema digest is the sha256 of forward/0008-programs-contracts.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0007-programs-integrity'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '0abead32319556cd525096dc1fec0dc80373eabdeca152ad05c23cf9a0eff432'
  ) THEN
    RAISE EXCEPTION '0008-programs-contracts requires the frozen 0007-programs-integrity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0008-programs-contracts'
  ) THEN
    RAISE EXCEPTION '0008-programs-contracts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0008-programs-contracts.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0008-programs-contracts', :'model_sha256', :'schema_sha256');

COMMIT;
