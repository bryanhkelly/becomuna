\echo 'Becomuna forward migration 0181-site-story'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0180-curriculum-plan-import'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='82ca34d60fad97ab88d0b78df6473dfdd61d5b1da5bf93e4bc0ed45a11574e54'
  ) THEN
    RAISE EXCEPTION '0181-site-story requires the 0180-curriculum-plan-import ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0181-site-story'
  ) THEN
    RAISE EXCEPTION '0181-site-story is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0181-site-story.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0181-site-story',:'model_sha256',:'schema_sha256');

COMMIT;
