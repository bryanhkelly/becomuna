\echo 'Becomuna forward migration 0262-attendance-letters-and-exit-codes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0261-student-care-records'
      AND model_sha256='08cc954505dc35a67815804f9f34924ad1513938269ce3cb0ef31ec3ae113aba'
      AND schema_sha256='99f0169076c71a77c23e303b252840fc256efdea67a05bb5e96c72aeb5862a99'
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
