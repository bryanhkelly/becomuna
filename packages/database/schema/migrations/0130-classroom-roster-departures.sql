\echo 'Becomuna forward migration 0130-classroom-roster-departures'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0129-calendar-series-and-workspace-range'
      AND model_sha256='9e8590383003b6b8fc966a6e18a33ccec6efe6f39d41b015af1f4615662b6d65'
      AND schema_sha256='eb3bd45e4cbea9f58af137fb33a3818c44abc6c5af30805cf2901d42db2e47dc'
  ) THEN
    RAISE EXCEPTION '0130-classroom-roster-departures requires the frozen 0129-calendar-series-and-workspace-range ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0130-classroom-roster-departures'
  ) THEN
    RAISE EXCEPTION '0130-classroom-roster-departures is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0130-classroom-roster-departures.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0130-classroom-roster-departures',:'model_sha256',:'schema_sha256');

COMMIT;
