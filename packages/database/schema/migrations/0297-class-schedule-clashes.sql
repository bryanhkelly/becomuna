\echo 'Becomuna forward migration 0297-class-schedule-clashes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0296-my-learning'
      AND model_sha256='634eb55a6664778b5b7edb883bd92b886feb783b38f5f5cac31dbe7dbea2b9cd'
      AND schema_sha256='6fd6285be67dc76e9177002b70506679320102ddb6cccea40d570954eca85ac4'
  ) THEN
    RAISE EXCEPTION '0297-class-schedule-clashes requires the 0296-my-learning ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0297-class-schedule-clashes'
  ) THEN
    RAISE EXCEPTION '0297-class-schedule-clashes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0297-class-schedule-clashes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0297-class-schedule-clashes',:'model_sha256',:'schema_sha256');

COMMIT;
