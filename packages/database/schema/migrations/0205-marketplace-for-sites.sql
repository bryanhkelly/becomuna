\echo 'Becomuna forward migration 0205-marketplace-for-sites'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0204-record-choices'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='37f5ac72f26c4c11f17566daefc25b3cc794df584d00f0d515178696397ae08c'
  ) THEN
    RAISE EXCEPTION '0205-marketplace-for-sites requires the 0204-record-choices ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0205-marketplace-for-sites'
  ) THEN
    RAISE EXCEPTION '0205-marketplace-for-sites is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0205-marketplace-for-sites.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0205-marketplace-for-sites',:'model_sha256',:'schema_sha256');

COMMIT;
