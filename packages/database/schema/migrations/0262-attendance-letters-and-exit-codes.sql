\echo 'Becomuna forward migration 0262-attendance-letters-and-exit-codes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0261-student-care-records'
      AND model_sha256='902b60fcad2133eedf4991105d0ecd7e3ea245067c095dfd4bb6f259f43c62c0'
      AND schema_sha256='3087350b8c88ebbed072d2a2a4c9949c6ef18e312b8723df506ac49cbfe8b455'
  ) THEN
    RAISE EXCEPTION '0262-attendance-letters-and-exit-codes requires the 0261-student-care-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0262-attendance-letters-and-exit-codes'
  ) THEN
    RAISE EXCEPTION '0262-attendance-letters-and-exit-codes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0262-attendance-letters-and-exit-codes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0262-attendance-letters-and-exit-codes',:'model_sha256',:'schema_sha256');

COMMIT;
