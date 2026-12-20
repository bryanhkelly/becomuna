\echo 'Becomuna forward migration 0153-my-contacts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0152-platform-organization'
      AND model_sha256='1fad582580c6288875ceeb8618b8f971e5f88ee28fa1539e89f406897953de15'
      AND schema_sha256='ac7b4d652d98c16dc8da87c4ed242ad5d6d8bcf489da9649d3af8e98fd35dd8d'
  ) THEN
    RAISE EXCEPTION '0153-my-contacts requires the 0152-platform-organization ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0153-my-contacts'
  ) THEN
    RAISE EXCEPTION '0153-my-contacts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0153-my-contacts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0153-my-contacts',:'model_sha256',:'schema_sha256');

COMMIT;
