\echo 'Becomuna forward migration 0186-organization-event-registration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0185-curriculum-plan-content-kinds'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='37010c49fed2072deae4d2dcc61ffd9e99b64d18af93c8dc4a881a5a135c01aa'
  ) THEN
    RAISE EXCEPTION '0186-organization-event-registration requires the 0185-curriculum-plan-content-kinds ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0186-organization-event-registration'
  ) THEN
    RAISE EXCEPTION '0186-organization-event-registration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0186-organization-event-registration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0186-organization-event-registration',:'model_sha256',:'schema_sha256');

COMMIT;
