\echo 'Becomuna forward migration 0245-organization-alert-administrators'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0244-family-missing-work'
      AND model_sha256='39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3'
      AND schema_sha256='2788406a4916fda221d311e9c7b4e6d0ec3f2a295193503fa9c79f5f32ff47cf'
  ) THEN
    RAISE EXCEPTION '0245-organization-alert-administrators requires the 0244-family-missing-work ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0245-organization-alert-administrators'
  ) THEN
    RAISE EXCEPTION '0245-organization-alert-administrators is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0245-organization-alert-administrators.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0245-organization-alert-administrators',:'model_sha256',:'schema_sha256');

COMMIT;
