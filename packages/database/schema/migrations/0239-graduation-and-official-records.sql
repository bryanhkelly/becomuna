\echo 'Becomuna forward migration 0239-graduation-and-official-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0238-transaction-admission-integrity'
      AND model_sha256='e260889612a35d15615712d36d5224b85c47cd7dccc2fbf274144df54136259c'
      AND schema_sha256='be8ed86880ee6c28ff1376627b9e2a70ed12623a8247c941f2146ea7d7b8eb23'
  ) THEN
    RAISE EXCEPTION '0239-graduation-and-official-records requires the 0238-transaction-admission-integrity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0239-graduation-and-official-records'
  ) THEN
    RAISE EXCEPTION '0239-graduation-and-official-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0239-graduation-and-official-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0239-graduation-and-official-records',:'model_sha256',:'schema_sha256');

COMMIT;
