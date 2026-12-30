\echo 'Becomuna forward migration 0268-attendance-letters-and-exit-codes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0267-student-care-records'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='99f0169076c71a77c23e303b252840fc256efdea67a05bb5e96c72aeb5862a99'
  ) THEN
    RAISE EXCEPTION '0268-attendance-letters-and-exit-codes requires the 0267-student-care-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0268-attendance-letters-and-exit-codes'
  ) THEN
    RAISE EXCEPTION '0268-attendance-letters-and-exit-codes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0268-attendance-letters-and-exit-codes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0268-attendance-letters-and-exit-codes',:'model_sha256',:'schema_sha256');

COMMIT;
