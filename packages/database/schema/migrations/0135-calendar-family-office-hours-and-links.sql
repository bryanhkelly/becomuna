\echo 'Becomuna forward migration 0135-calendar-family-office-hours-and-links'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0134-calendar-closures-and-due-dates'
      AND model_sha256='52ae5f4eb8ebe46b38d201f3aea2d5d3def7bda14926b743028287494494b40a'
      AND schema_sha256='9cb992d186d31ad677430558342666826478bf9c698c3f117d4855e2f26598a0'
  ) THEN
    RAISE EXCEPTION '0135-calendar-family-office-hours-and-links requires the frozen 0134-calendar-closures-and-due-dates ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0135-calendar-family-office-hours-and-links'
  ) THEN
    RAISE EXCEPTION '0135-calendar-family-office-hours-and-links is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0135-calendar-family-office-hours-and-links.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0135-calendar-family-office-hours-and-links',:'model_sha256',:'schema_sha256');

COMMIT;
