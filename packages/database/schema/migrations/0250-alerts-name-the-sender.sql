\echo 'Becomuna forward migration 0250-alerts-name-the-sender'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0249-child-and-teen-accounts'
      AND model_sha256='d86ee0b15fd4217c4a8c912cedfd933db103b206c244f350d5dfe422d3bb18ad'
      AND schema_sha256='94e444f4b409ac5195b7eaca97df3f1c438a41db794e4e5a88b54cba676b8ae2'
  ) THEN
    RAISE EXCEPTION '0250-alerts-name-the-sender requires the 0249-child-and-teen-accounts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0250-alerts-name-the-sender'
  ) THEN
    RAISE EXCEPTION '0250-alerts-name-the-sender is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0250-alerts-name-the-sender.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0250-alerts-name-the-sender',:'model_sha256',:'schema_sha256');

COMMIT;
