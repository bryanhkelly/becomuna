\echo 'Becomuna forward migration 0134-calendar-closures-and-due-dates'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0133-site-device-administration'
      AND model_sha256='bce8c884c02ddff1280835bad0f8ab55fe3e39f6be45cb852f6dbf3a3366f90e'
      AND schema_sha256='3399edbaa7489b6772ff1c3bf06c9afe447d7021ad74cbf44c88a72d1e81800d'
  ) THEN
    RAISE EXCEPTION '0134-calendar-closures-and-due-dates requires the frozen 0133-site-device-administration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0134-calendar-closures-and-due-dates'
  ) THEN
    RAISE EXCEPTION '0134-calendar-closures-and-due-dates is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0134-calendar-closures-and-due-dates.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0134-calendar-closures-and-due-dates',:'model_sha256',:'schema_sha256');

COMMIT;
