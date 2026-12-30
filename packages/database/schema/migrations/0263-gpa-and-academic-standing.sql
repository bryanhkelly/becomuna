\echo 'Becomuna forward migration 0263-gpa-and-academic-standing'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0262-gradebook-published-work'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='024bd03ec24b83a6d5ad9284e1684fc44f89208fccee211e8000d0d1cbbb4181'
  ) THEN
    RAISE EXCEPTION '0263-gpa-and-academic-standing requires the 0262-gradebook-published-work ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0263-gpa-and-academic-standing'
  ) THEN
    RAISE EXCEPTION '0263-gpa-and-academic-standing is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0263-gpa-and-academic-standing.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0263-gpa-and-academic-standing',:'model_sha256',:'schema_sha256');

COMMIT;
