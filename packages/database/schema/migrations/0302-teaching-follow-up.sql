\echo 'Becomuna forward migration 0302-teaching-follow-up'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0301-record-documents'
      AND model_sha256='45fdda837420bc46591aa063681088954f5eec103bf88b47d6236f210598f4fa'
      AND schema_sha256='c336ffa003932a2c71d60047b078bd94178ea3aa5fc1dff5204b9bea944c21dd'
  ) THEN
    RAISE EXCEPTION '0302-teaching-follow-up requires the 0301-record-documents ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0302-teaching-follow-up'
  ) THEN
    RAISE EXCEPTION '0302-teaching-follow-up is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0302-teaching-follow-up.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0302-teaching-follow-up',:'model_sha256',:'schema_sha256');

COMMIT;
