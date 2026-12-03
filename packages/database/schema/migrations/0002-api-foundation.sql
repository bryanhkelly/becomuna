\echo 'Becomuna forward migration 0002-api-foundation'
\set ON_ERROR_STOP on

-- One transaction: refuse an existing row, apply the forward artifact, then record it.
-- The recorded schema digest is the sha256 of the frozen artifact executed here.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0001-v047'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192'
  ) THEN
    RAISE EXCEPTION 'baseline 0001-v047 is missing or does not match the historical artifact';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0002-api-foundation'
  ) THEN
    RAISE EXCEPTION '0002-api-foundation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir 0002-api-foundation.artifact.sql

GRANT SELECT ON TABLE public.becomuna_migration_history TO becomuna_app;

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0002-api-foundation', :'model_sha256', :'schema_sha256');

COMMIT;
