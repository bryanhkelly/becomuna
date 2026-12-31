\echo 'Becomuna forward migration 0292-class-session-patterns'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0291-class-schedule-clashes'
      AND model_sha256='384c0dde34fb2afb161f6c456ca81f7c5208de05ecc914a02c92378660996612'
      AND schema_sha256='e58e01e2bc5f351dd8368c4c7b171c75cc5cece0473b2b728d5356f5ff015c5e'
  ) THEN
    RAISE EXCEPTION '0292-class-session-patterns requires the 0291-class-schedule-clashes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0292-class-session-patterns'
  ) THEN
    RAISE EXCEPTION '0292-class-session-patterns is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0292-class-session-patterns.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0292-class-session-patterns',:'model_sha256',:'schema_sha256');

COMMIT;
