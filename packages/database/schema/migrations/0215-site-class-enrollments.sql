\echo 'Becomuna forward migration 0215-site-class-enrollments'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0214-website-design-catalog-1-23'
      AND model_sha256='bdfc0cfed0f2b9056da0a40e4a25174cea5d08d3e54fc398cf1d1273288467f4'
      AND schema_sha256='37ecc925c66d286599798d0bfbf060017eb796d631f1ccc835560e8fe0e5e8d7'
  ) THEN
    RAISE EXCEPTION '0215-site-class-enrollments requires the 0214-website-design-catalog-1-23 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0215-site-class-enrollments'
  ) THEN
    RAISE EXCEPTION '0215-site-class-enrollments is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0215-site-class-enrollments.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0215-site-class-enrollments',:'model_sha256',:'schema_sha256');

COMMIT;
