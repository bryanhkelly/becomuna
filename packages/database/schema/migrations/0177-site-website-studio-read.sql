\echo 'Becomuna forward migration 0177-site-website-studio-read'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0176-website-design-catalog'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='60401f7f73b63f6144f8644db9622598e4af22504fa6339fad6c01c6fe0d4b1a'
  ) THEN
    RAISE EXCEPTION '0177-site-website-studio-read requires the 0176-website-design-catalog ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0177-site-website-studio-read'
  ) THEN
    RAISE EXCEPTION '0177-site-website-studio-read is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0177-site-website-studio-read.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0177-site-website-studio-read',:'model_sha256',:'schema_sha256');

COMMIT;
