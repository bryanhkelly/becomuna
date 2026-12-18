\echo 'Becomuna forward migration 0136-calendar-event-series-edits'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0135-calendar-family-office-hours-and-links'
      AND model_sha256='02b38a726d4f52c804bf15afb2fc823dec36d2bf2b2b9d1cdbde981c86ee7980'
      AND schema_sha256='eb0d794649f23f37804f480719c2f3eb23a0017da09ac3bd6e2f877255442da2'
  ) THEN
    RAISE EXCEPTION '0136-calendar-event-series-edits requires the frozen 0135-calendar-family-office-hours-and-links ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0136-calendar-event-series-edits'
  ) THEN
    RAISE EXCEPTION '0136-calendar-event-series-edits is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0136-calendar-event-series-edits.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0136-calendar-event-series-edits',:'model_sha256',:'schema_sha256');

COMMIT;
