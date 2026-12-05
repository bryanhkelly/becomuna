\echo 'Becomuna forward migration 0036-resource-grants-meeting-launch'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0035-operational-closure'
      AND model_sha256='d34038a5bb98e328addc69a238b0f8c5f0bba5607a5f99041846993127d06064'
      AND schema_sha256='79bc5b6b28d9947db5d2b02374d6af25ea0e687b0ae434d8a9b75716ef6b6648'
  ) THEN
    RAISE EXCEPTION '0036-resource-grants-meeting-launch requires the frozen 0035-operational-closure ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0036-resource-grants-meeting-launch'
  ) THEN
    RAISE EXCEPTION '0036-resource-grants-meeting-launch is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0036-resource-grants-meeting-launch.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0036-resource-grants-meeting-launch',:'model_sha256',:'schema_sha256');

COMMIT;
