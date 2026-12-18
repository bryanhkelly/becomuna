\echo 'Becomuna forward migration 0129-calendar-series-and-workspace-range'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0128-session-security'
      AND model_sha256='c68ef7a9f11e884309e02142dd520c8620c660d4e7ea82d1f453a71976e76a39'
      AND schema_sha256='3a61bafe847cf0a1bdcc9fb84aae3be5083494765af35475dbc6c177ed10ee97'
  ) THEN
    RAISE EXCEPTION '0129-calendar-series-and-workspace-range requires the frozen 0128-session-security ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0129-calendar-series-and-workspace-range'
  ) THEN
    RAISE EXCEPTION '0129-calendar-series-and-workspace-range is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0129-calendar-series-and-workspace-range.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0129-calendar-series-and-workspace-range',:'model_sha256',:'schema_sha256');

COMMIT;
