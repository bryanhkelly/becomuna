\echo 'Becomuna forward migration 0035-resource-grants-meeting-launch'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0034-shared-foundation-structure'
      AND model_sha256='af39fc3d8adf7f33ca944ae187e95ae4d21141d8797798fe95d574151528f419'
      AND schema_sha256='ac50542c821d2981d8dec61c5ab665f4a84769a58a78d711869da308d047f11c'
  ) THEN
    RAISE EXCEPTION '0035-resource-grants-meeting-launch requires the frozen 0034-shared-foundation-structure ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0035-resource-grants-meeting-launch'
  ) THEN
    RAISE EXCEPTION '0035-resource-grants-meeting-launch is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0035-resource-grants-meeting-launch.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0035-resource-grants-meeting-launch',:'model_sha256',:'schema_sha256');

COMMIT;
