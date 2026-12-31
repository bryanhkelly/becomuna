\echo 'Becomuna forward migration 0298-class-session-patterns'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0297-class-schedule-clashes'
      AND model_sha256='634eb55a6664778b5b7edb883bd92b886feb783b38f5f5cac31dbe7dbea2b9cd'
      AND schema_sha256='af8740980e0364c111723b2e4fb2912f559176caad331c72c84d564a4c431a1e'
  ) THEN
    RAISE EXCEPTION '0298-class-session-patterns requires the 0297-class-schedule-clashes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0298-class-session-patterns'
  ) THEN
    RAISE EXCEPTION '0298-class-session-patterns is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0298-class-session-patterns.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0298-class-session-patterns',:'model_sha256',:'schema_sha256');

COMMIT;
