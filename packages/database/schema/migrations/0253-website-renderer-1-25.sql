\echo 'Becomuna forward migration 0253-website-renderer-1-25'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0252-study-group-policy-text'
      AND model_sha256='20236b0b3ccf4f230c0822e1cca48e7faae025bf92c6e0e9a2f7a572318fad40'
      AND schema_sha256='2f28ed643eeb54d33efbd902bc59cd6eb64941a4a510677b81d6ec6633a7b5d0'
  ) THEN
    RAISE EXCEPTION '0253-website-renderer-1-25 requires the 0252-study-group-policy-text ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0253-website-renderer-1-25'
  ) THEN
    RAISE EXCEPTION '0253-website-renderer-1-25 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0253-website-renderer-1-25.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0253-website-renderer-1-25',:'model_sha256',:'schema_sha256');

COMMIT;
