\echo 'Becomuna forward migration 0264-admission-questions-and-references'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0263-gpa-and-academic-standing'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='e1880f5f20514294f4e2ed3beb1f8bd344d078f34c75e5a00719bc5c47137332'
  ) THEN
    RAISE EXCEPTION '0264-admission-questions-and-references requires the 0263-gpa-and-academic-standing ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0264-admission-questions-and-references'
  ) THEN
    RAISE EXCEPTION '0264-admission-questions-and-references is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0264-admission-questions-and-references.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0264-admission-questions-and-references',:'model_sha256',:'schema_sha256');

COMMIT;
