\echo 'Becomuna forward migration 0212-safety-alerts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0211-private-messages'
      AND model_sha256='bdfc0cfed0f2b9056da0a40e4a25174cea5d08d3e54fc398cf1d1273288467f4'
      AND schema_sha256='123e88a3ea81e46504600761697f538d5ce92be1db3c476eeed6a35c207c75df'
  ) THEN
    RAISE EXCEPTION '0212-safety-alerts requires the 0211-private-messages ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0212-safety-alerts'
  ) THEN
    RAISE EXCEPTION '0212-safety-alerts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0212-safety-alerts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0212-safety-alerts',:'model_sha256',:'schema_sha256');

COMMIT;
