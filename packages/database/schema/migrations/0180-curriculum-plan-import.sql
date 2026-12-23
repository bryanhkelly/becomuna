\echo 'Becomuna forward migration 0180-curriculum-plan-import'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0179-site-story-consent'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='34cf21b1d8c16598d2e2ee12fd56411a6ffe43f853c7f9c597dd287a9cf4e8a7'
  ) THEN
    RAISE EXCEPTION '0180-curriculum-plan-import requires the 0179-site-story-consent ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0180-curriculum-plan-import'
  ) THEN
    RAISE EXCEPTION '0180-curriculum-plan-import is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0180-curriculum-plan-import.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0180-curriculum-plan-import',:'model_sha256',:'schema_sha256');

COMMIT;
