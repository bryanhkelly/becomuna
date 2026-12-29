\echo 'Becomuna forward migration 0243-guardians-read-official-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0242-password-upgrade-group-policy-and-roles'
      AND model_sha256='39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3'
      AND schema_sha256='10ed9018e3112224753785db739f82ab36bc3edbf5b41e7575d2cf2c61ea4a8b'
  ) THEN
    RAISE EXCEPTION '0243-guardians-read-official-records requires the 0242-password-upgrade-group-policy-and-roles ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0243-guardians-read-official-records'
  ) THEN
    RAISE EXCEPTION '0243-guardians-read-official-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0243-guardians-read-official-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0243-guardians-read-official-records',:'model_sha256',:'schema_sha256');

COMMIT;
