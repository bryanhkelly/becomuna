\echo 'Becomuna forward migration 0191-website-renderer-1-21'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0190-site-website-preview-offerings'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='6cf33551ba4aad5ce53eaf056bbc6503773e7cd6e40a3524161e3568f2e91b40'
  ) THEN
    RAISE EXCEPTION '0191-website-renderer-1-21 requires the 0190-site-website-preview-offerings ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0191-website-renderer-1-21'
  ) THEN
    RAISE EXCEPTION '0191-website-renderer-1-21 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0191-website-renderer-1-21.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0191-website-renderer-1-21',:'model_sha256',:'schema_sha256');

COMMIT;
