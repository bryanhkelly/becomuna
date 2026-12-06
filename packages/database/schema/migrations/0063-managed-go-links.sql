\echo 'Becomuna forward migration 0063-managed-go-links'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0062-friendly-site-identity'
      AND model_sha256='8ee99d35ed3101055536d78e45ed9d5d8d82dc8cb3cf1c3b390c0aee9dd3ca9b'
      AND schema_sha256='e5da71efe37d2a862d3239a04fba4052927037d62656c100a6ad3320a12ba849'
  ) THEN
    RAISE EXCEPTION '0063-managed-go-links requires the frozen 0062-friendly-site-identity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0063-managed-go-links'
  ) THEN
    RAISE EXCEPTION '0063-managed-go-links is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0063-managed-go-links.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0063-managed-go-links',:'model_sha256',:'schema_sha256');

COMMIT;
