\echo 'Becomuna forward migration 0190-site-website-preview-offerings'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0189-personal-calendar-invitees-and-future-starts'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='c52648c66c8ab5f9da7710e1dab266a4c9abd49ddc11499dd31d274e112997fb'
  ) THEN
    RAISE EXCEPTION '0190-site-website-preview-offerings requires the 0189-personal-calendar-invitees-and-future-starts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0190-site-website-preview-offerings'
  ) THEN
    RAISE EXCEPTION '0190-site-website-preview-offerings is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0190-site-website-preview-offerings.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0190-site-website-preview-offerings',:'model_sha256',:'schema_sha256');

COMMIT;
