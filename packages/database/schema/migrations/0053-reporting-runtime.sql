\echo 'Becomuna forward migration 0053-reporting-runtime'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0052-study-groups-calendar-projections'
      AND model_sha256='257adc6f9a4734fb71d72bad03b3a60578a3bf326a102f84eac7b57269ee63af'
      AND schema_sha256='b649e10b47bee042ffcb06315aa63d669a5391e8f8ea025b790f026a97e02f99'
  ) THEN
    RAISE EXCEPTION '0053-reporting-runtime requires the frozen 0052-study-groups-calendar-projections ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0053-reporting-runtime'
  ) THEN
    RAISE EXCEPTION '0053-reporting-runtime is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0053-reporting-runtime.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0053-reporting-runtime',:'model_sha256',:'schema_sha256');

COMMIT;
