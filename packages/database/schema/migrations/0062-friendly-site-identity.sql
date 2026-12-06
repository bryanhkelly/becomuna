\echo 'Becomuna forward migration 0062-friendly-site-identity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0061-registration-readback'
      AND model_sha256='3b289507b674db7afb1bc6a3b0ff599755a753e0adbace918a2faecc1eb5f272'
      AND schema_sha256='f05cc5a7e0bcccb04ebe86b2b02c956092ca0bab9223d246c98a0786b08f226a'
  ) THEN
    RAISE EXCEPTION '0062-friendly-site-identity requires the frozen 0061-registration-readback ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0062-friendly-site-identity'
  ) THEN
    RAISE EXCEPTION '0062-friendly-site-identity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0062-friendly-site-identity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0062-friendly-site-identity',:'model_sha256',:'schema_sha256');

COMMIT;
