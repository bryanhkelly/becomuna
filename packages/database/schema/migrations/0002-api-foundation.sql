\echo 'Becomuna forward migration 0002-api-foundation'
\set ON_ERROR_STOP on

-- Apply only after the immutable 0001-v047 ledger row is present.
-- This file does not rewrite that row or the baseline checksums.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0001-v047'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192'
  ) THEN
    RAISE EXCEPTION 'baseline 0001-v047 historical ledger is missing; do not reapply baseline DDL';
  END IF;
END
$$;

\ir ../api_foundation.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0002-api-foundation', :'model_sha256', :'schema_sha256')
ON CONFLICT (version) DO NOTHING;
