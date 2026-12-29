\echo 'Becomuna forward migration 0241-safety-staff-messages'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0240-message-inbox'
      AND model_sha256='39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3'
      AND schema_sha256='6fb2b0f9fd1226c21dacfb0b796dfddd265fffa12a79b8d74f2fba1ad3e4447a'
  ) THEN
    RAISE EXCEPTION '0241-safety-staff-messages requires the 0240-message-inbox ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0241-safety-staff-messages'
  ) THEN
    RAISE EXCEPTION '0241-safety-staff-messages is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0241-safety-staff-messages.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0241-safety-staff-messages',:'model_sha256',:'schema_sha256');

COMMIT;
