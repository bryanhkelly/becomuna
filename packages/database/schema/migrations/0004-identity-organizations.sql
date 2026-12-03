\echo 'Becomuna forward migration 0004-identity-organizations'
\set ON_ERROR_STOP on

-- One transaction: require the frozen 0003 row, apply this artifact, then record it.
-- The recorded schema digest is the sha256 of forward/0004-identity-organizations.sql.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0003-request-context'
      AND model_sha256 = 'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8'
      AND schema_sha256 = '02a991b816f64ad32a4b61d3846b56da7ab68149dc68c73ba56e85e9c62d3d12'
  ) THEN
    RAISE EXCEPTION '0004-identity-organizations requires the frozen 0003-request-context ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0004-identity-organizations'
  ) THEN
    RAISE EXCEPTION '0004-identity-organizations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0004-identity-organizations.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0004-identity-organizations', :'model_sha256', :'schema_sha256');

COMMIT;
