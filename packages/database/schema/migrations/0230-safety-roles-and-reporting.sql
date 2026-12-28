\echo 'Becomuna forward migration 0230-safety-roles-and-reporting'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0229-gradebook-basics'
      AND model_sha256='d1cd0d101498033fc4faca418571ae4fb56f3c2e7d24e8f6c4e50312d83d87a3'
      AND schema_sha256='005d50382f6b51d9d7879e8f2ea1baaabb1986a89050b5a3628aa505ddb2fe7e'
  ) THEN
    RAISE EXCEPTION '0230-safety-roles-and-reporting requires the 0229-gradebook-basics ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0230-safety-roles-and-reporting'
  ) THEN
    RAISE EXCEPTION '0230-safety-roles-and-reporting is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0230-safety-roles-and-reporting.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0230-safety-roles-and-reporting',:'model_sha256',:'schema_sha256');

COMMIT;
