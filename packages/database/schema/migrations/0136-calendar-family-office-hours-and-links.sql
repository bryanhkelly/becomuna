\echo 'Becomuna forward migration 0136-calendar-family-office-hours-and-links'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0135-calendar-closures-and-due-dates'
      AND model_sha256='b18ef4067c516513ed2d90eb64e67aa9bc194c7c3fcd570fb2feebb2e33e5c5c'
      AND schema_sha256='9cb992d186d31ad677430558342666826478bf9c698c3f117d4855e2f26598a0'
  ) THEN
    RAISE EXCEPTION '0136-calendar-family-office-hours-and-links requires the frozen 0135-calendar-closures-and-due-dates ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0136-calendar-family-office-hours-and-links'
  ) THEN
    RAISE EXCEPTION '0136-calendar-family-office-hours-and-links is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0136-calendar-family-office-hours-and-links.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0136-calendar-family-office-hours-and-links',:'model_sha256',:'schema_sha256');

COMMIT;
