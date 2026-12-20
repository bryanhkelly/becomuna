\echo 'Becomuna forward migration 0159-site-compliance-documents'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0158-edit-ended-appointments'
      AND model_sha256='794d46844675309f50b32e424308d6c5b891d5b35d9addd5ad25e00e0f768496'
      AND schema_sha256='e2e4965afe1db11a8135a7f13569d47fccbd825aeb7c52810e281367a033bd69'
  ) THEN
    RAISE EXCEPTION '0159-site-compliance-documents requires the 0158-edit-ended-appointments ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0159-site-compliance-documents'
  ) THEN
    RAISE EXCEPTION '0159-site-compliance-documents is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0159-site-compliance-documents.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0159-site-compliance-documents',:'model_sha256',:'schema_sha256');

COMMIT;
