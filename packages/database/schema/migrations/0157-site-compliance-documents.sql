\echo 'Becomuna forward migration 0157-site-compliance-documents'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0156-site-location-delivery'
      AND model_sha256='794d46844675309f50b32e424308d6c5b891d5b35d9addd5ad25e00e0f768496'
      AND schema_sha256='f2885c574b5710fd0679b31c86800903f18cf320706d73926d018785c9fe9ab1'
  ) THEN
    RAISE EXCEPTION '0157-site-compliance-documents requires the 0156-site-location-delivery ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0157-site-compliance-documents'
  ) THEN
    RAISE EXCEPTION '0157-site-compliance-documents is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0157-site-compliance-documents.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0157-site-compliance-documents',:'model_sha256',:'schema_sha256');

COMMIT;
