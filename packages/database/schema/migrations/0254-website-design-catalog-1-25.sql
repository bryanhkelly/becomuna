\echo 'Becomuna forward migration 0254-website-design-catalog-1-25'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0253-website-renderer-1-25'
      AND model_sha256='20236b0b3ccf4f230c0822e1cca48e7faae025bf92c6e0e9a2f7a572318fad40'
      AND schema_sha256='c8576e750691f8eb2a38bb0d5072aad8d581a40e3a720c7d87136ac64b012d5c'
  ) THEN
    RAISE EXCEPTION '0254-website-design-catalog-1-25 requires the 0253-website-renderer-1-25 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0254-website-design-catalog-1-25'
  ) THEN
    RAISE EXCEPTION '0254-website-design-catalog-1-25 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0254-website-design-catalog-1-25.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0254-website-design-catalog-1-25',:'model_sha256',:'schema_sha256');

COMMIT;
