\echo 'Becomuna forward migration 0199-api-queued-email'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0198-site-address-rename'
      AND model_sha256='1cd0de78aa86ce34f4712182155c0bde3f0261922f5ad3ddba62feaea8d62ae3'
      AND schema_sha256='fd4de499e1c7e57b310bba7f30016f8b7fddf68784b5f782db5041c454a4d333'
  ) THEN
    RAISE EXCEPTION '0199-api-queued-email requires the 0198-site-address-rename ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0199-api-queued-email'
  ) THEN
    RAISE EXCEPTION '0199-api-queued-email is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0199-api-queued-email.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0199-api-queued-email',:'model_sha256',:'schema_sha256');

COMMIT;
