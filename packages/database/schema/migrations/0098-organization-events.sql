\echo 'Becomuna forward migration 0098-organization-events'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0097-room-reservation-exclusion'
      AND model_sha256='2325ccff93b320f4ec360e59b583b9c12b3daa2e9e0b5471f926e09dd3ce573a'
      AND schema_sha256='b670e339edc2862a2b2595c047b3ca85c774c115b8f9756b89ecbbf27d1e832b'
  ) THEN
    RAISE EXCEPTION '0098-organization-events requires the frozen 0097-room-reservation-exclusion ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0098-organization-events'
  ) THEN
    RAISE EXCEPTION '0098-organization-events is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0098-organization-events.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0098-organization-events',:'model_sha256',:'schema_sha256');

COMMIT;
