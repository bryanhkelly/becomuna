\echo 'Becomuna forward migration 0138-account-security-devices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0137-calendar-event-series-edits'
      AND model_sha256='b18ef4067c516513ed2d90eb64e67aa9bc194c7c3fcd570fb2feebb2e33e5c5c'
      AND schema_sha256='f8f80710aa363644296fd9bf9103fe4fda76ec3deb8819cd96f2455ebc64422f'
  ) THEN
    RAISE EXCEPTION '0138-account-security-devices requires the 0137-calendar-event-series-edits ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0138-account-security-devices'
  ) THEN
    RAISE EXCEPTION '0138-account-security-devices is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0138-account-security-devices.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0138-account-security-devices',:'model_sha256',:'schema_sha256');

COMMIT;
