\echo 'Becomuna forward migration 0257-attendance-letters-and-exit-codes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0256-student-care-records'
      AND model_sha256='14990a44c26a429155de7cae4ab6979886e3b297a043311cb8290edcefc5e650'
      AND schema_sha256='3087350b8c88ebbed072d2a2a4c9949c6ef18e312b8723df506ac49cbfe8b455'
  ) THEN
    RAISE EXCEPTION '0257-attendance-letters-and-exit-codes requires the 0256-student-care-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0257-attendance-letters-and-exit-codes'
  ) THEN
    RAISE EXCEPTION '0257-attendance-letters-and-exit-codes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0257-attendance-letters-and-exit-codes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0257-attendance-letters-and-exit-codes',:'model_sha256',:'schema_sha256');

COMMIT;
