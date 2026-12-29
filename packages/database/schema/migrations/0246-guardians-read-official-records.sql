\echo 'Becomuna forward migration 0246-guardians-read-official-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0245-organization-alert-administrators'
      AND model_sha256='39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3'
      AND schema_sha256='6525ad547fd5e140953b656341372c2d26c6540561e833d9570bb5b4cac80569'
  ) THEN
    RAISE EXCEPTION '0246-guardians-read-official-records requires the 0245-organization-alert-administrators ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0246-guardians-read-official-records'
  ) THEN
    RAISE EXCEPTION '0246-guardians-read-official-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0246-guardians-read-official-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0246-guardians-read-official-records',:'model_sha256',:'schema_sha256');

COMMIT;
