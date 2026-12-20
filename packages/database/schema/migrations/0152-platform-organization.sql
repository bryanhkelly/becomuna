\echo 'Becomuna forward migration 0152-platform-organization'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0151-launch-studio-shared-facts'
      AND model_sha256='705c5adad78236fdec8b183120bbfd108bd622fada0900cd649213ee47d64572'
      AND schema_sha256='2249d285bd7b2ab9212a8de437c4577aacab30715409ea332eb07b3d108059c3'
  ) THEN
    RAISE EXCEPTION '0152-platform-organization requires the 0151-launch-studio-shared-facts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0152-platform-organization'
  ) THEN
    RAISE EXCEPTION '0152-platform-organization is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0152-platform-organization.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0152-platform-organization',:'model_sha256',:'schema_sha256');

COMMIT;
