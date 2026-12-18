\echo 'Becomuna forward migration 0143-account-security-devices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0142-person-record-depth'
      AND model_sha256='650dd66523a2f06caa07a0fda6050c6947e6662fc9eee633e840886cecba4d75'
      AND schema_sha256='c26ba317336c8ce63a2fb681779e691131e6b5cfb48ae1ca1f2aa4ce862fe7b4'
  ) THEN
    RAISE EXCEPTION '0143-account-security-devices requires the 0142-person-record-depth ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0143-account-security-devices'
  ) THEN
    RAISE EXCEPTION '0143-account-security-devices is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0143-account-security-devices.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0143-account-security-devices',:'model_sha256',:'schema_sha256');

COMMIT;
