\echo 'Becomuna forward migration 0178-review-recording-attendance'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0177-site-website-studio-read'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='c26760d868d945cb28a66f197b740665a9d0d166980b0b4f20b05e1880af5596'
  ) THEN
    RAISE EXCEPTION '0178-review-recording-attendance requires the 0177-site-website-studio-read ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0178-review-recording-attendance'
  ) THEN
    RAISE EXCEPTION '0178-review-recording-attendance is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0178-review-recording-attendance.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0178-review-recording-attendance',:'model_sha256',:'schema_sha256');

COMMIT;
