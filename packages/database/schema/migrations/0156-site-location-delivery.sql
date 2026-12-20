\echo 'Becomuna forward migration 0156-site-location-delivery'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0155-person-appointments'
      AND model_sha256='d53820117e62e3db07f39e33bbddf87b72e1cca7f1426c6dcb91fc00047321ce'
      AND schema_sha256='1b63928bf3a535da041fae93b9137264a335c9bb4c52ce7abbfad6596ad6c957'
  ) THEN
    RAISE EXCEPTION '0156-site-location-delivery requires the 0155-person-appointments ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0156-site-location-delivery'
  ) THEN
    RAISE EXCEPTION '0156-site-location-delivery is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0156-site-location-delivery.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0156-site-location-delivery',:'model_sha256',:'schema_sha256');

COMMIT;
