\echo 'Becomuna forward migration 0052-study-groups-calendar-projections'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0051-study-groups'
      AND model_sha256='257adc6f9a4734fb71d72bad03b3a60578a3bf326a102f84eac7b57269ee63af'
      AND schema_sha256='d24c78cc9319a97b7e90d78693be1a85c7b602a75ce1d6d035d631fed89aa883'
  ) THEN
    RAISE EXCEPTION '0052-study-groups-calendar-projections requires the frozen 0051-study-groups ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0052-study-groups-calendar-projections'
  ) THEN
    RAISE EXCEPTION '0052-study-groups-calendar-projections is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0052-study-groups-calendar-projections.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0052-study-groups-calendar-projections',:'model_sha256',:'schema_sha256');

COMMIT;
