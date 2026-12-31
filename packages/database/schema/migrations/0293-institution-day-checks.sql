\echo 'Becomuna forward migration 0293-institution-day-checks'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0292-class-session-patterns'
      AND model_sha256='384c0dde34fb2afb161f6c456ca81f7c5208de05ecc914a02c92378660996612'
      AND schema_sha256='3ab7eae48cb2b8d1ff3c371caf10f01e3ba3966de6112cd8ca846ba0dcb599d5'
  ) THEN
    RAISE EXCEPTION '0293-institution-day-checks requires the 0292-class-session-patterns ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0293-institution-day-checks'
  ) THEN
    RAISE EXCEPTION '0293-institution-day-checks is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0293-institution-day-checks.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0293-institution-day-checks',:'model_sha256',:'schema_sha256');

COMMIT;
