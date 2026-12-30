\echo 'Becomuna forward migration 0269-record-search'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0268-attendance-letters-and-exit-codes'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='ed90e9992cd7e7154078a0bc2fb04aba937bfd591d2856c987e0d8aee38573a9'
  ) THEN
    RAISE EXCEPTION '0269-record-search requires the 0268-attendance-letters-and-exit-codes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0269-record-search'
  ) THEN
    RAISE EXCEPTION '0269-record-search is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0269-record-search.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0269-record-search',:'model_sha256',:'schema_sha256');

COMMIT;
