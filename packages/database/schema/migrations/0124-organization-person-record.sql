\echo 'Becomuna forward migration 0124-organization-person-record'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0123-learning-workspace-reads'
      AND model_sha256='b4dc99cb2a4d0f6bfae73505c2897c2dbe95a48940c4ae79a94c84b68e3cbd5c'
      AND schema_sha256='78b202b23eaf8dbe8e8d1bd6c12a9f440c084b783d2613ebc50d8d7276e2dd76'
  ) THEN
    RAISE EXCEPTION '0124-organization-person-record requires the 0123-learning-workspace-reads ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0124-organization-person-record'
  ) THEN
    RAISE EXCEPTION '0124-organization-person-record is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0124-organization-person-record.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0124-organization-person-record',:'model_sha256',:'schema_sha256');

COMMIT;