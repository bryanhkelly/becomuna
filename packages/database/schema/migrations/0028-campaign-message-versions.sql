\echo 'Becomuna forward migration 0028-campaign-message-versions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0027-operation-staff-placement'
      AND model_sha256='d1a9024f0f43915bccc9e4cf79b9b1690cda0c279fcbd17effe529d98d84e1d7'
      AND schema_sha256='642f9045131522b25bcc5f2c70bfa5736069e6f9195c3578154cd88ef1115077'
  ) THEN
    RAISE EXCEPTION '0028-campaign-message-versions requires the frozen 0027-operation-staff-placement ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0028-campaign-message-versions'
  ) THEN
    RAISE EXCEPTION '0028-campaign-message-versions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0028-campaign-message-versions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0028-campaign-message-versions',:'model_sha256',:'schema_sha256');

COMMIT;
