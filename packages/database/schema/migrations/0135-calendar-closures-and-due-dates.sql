\echo 'Becomuna forward migration 0135-calendar-closures-and-due-dates'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0134-curriculum-supplier-payouts'
      AND model_sha256='53ba743982c2238381447383ee4ca9a879101854751ee9c96062df4e8a64dd7f'
      AND schema_sha256='e3bdc474b044fbb9756b0900fd93a9ef681954015ba3a1a49feb34ce4351b432'
  ) THEN
    RAISE EXCEPTION '0135-calendar-closures-and-due-dates requires the frozen 0134-curriculum-supplier-payouts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0135-calendar-closures-and-due-dates'
  ) THEN
    RAISE EXCEPTION '0135-calendar-closures-and-due-dates is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0135-calendar-closures-and-due-dates.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0135-calendar-closures-and-due-dates',:'model_sha256',:'schema_sha256');

COMMIT;
