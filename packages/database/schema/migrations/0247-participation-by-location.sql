\echo 'Becomuna forward migration 0247-participation-by-location'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0246-guardians-read-official-records'
      AND model_sha256='32c490ff78c2c90b6dd46007f58f967ece802845c8f65a68488ae248daf2a3ef'
      AND schema_sha256='7e552d4d3681a2d441621a5a8dc312a14609d568497d4a82e57297d0dc178071'
  ) THEN
    RAISE EXCEPTION '0247-participation-by-location requires the 0246-guardians-read-official-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0247-participation-by-location'
  ) THEN
    RAISE EXCEPTION '0247-participation-by-location is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0247-participation-by-location.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0247-participation-by-location',:'model_sha256',:'schema_sha256');

COMMIT;
