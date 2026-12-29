\echo 'Becomuna forward migration 0244-participation-by-location'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0243-guardians-read-official-records'
      AND model_sha256='50a1f6f46d4b70915e99bbe9093c232515d9f382bb50624aa9942fd743a747cd'
      AND schema_sha256='7e552d4d3681a2d441621a5a8dc312a14609d568497d4a82e57297d0dc178071'
  ) THEN
    RAISE EXCEPTION '0244-participation-by-location requires the 0243-guardians-read-official-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0244-participation-by-location'
  ) THEN
    RAISE EXCEPTION '0244-participation-by-location is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0244-participation-by-location.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0244-participation-by-location',:'model_sha256',:'schema_sha256');

COMMIT;
