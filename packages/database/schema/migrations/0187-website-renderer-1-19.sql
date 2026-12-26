\echo 'Becomuna forward migration 0187-website-renderer-1-19'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0186-organization-event-registration'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='588f6f05acd4eddc642ea6e7420aae8bdb93e5691e9ede4ffa3d9a04ce500e41'
  ) THEN
    RAISE EXCEPTION '0187-website-renderer-1-19 requires the 0186-organization-event-registration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0187-website-renderer-1-19'
  ) THEN
    RAISE EXCEPTION '0187-website-renderer-1-19 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0187-website-renderer-1-19.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0187-website-renderer-1-19',:'model_sha256',:'schema_sha256');

COMMIT;
