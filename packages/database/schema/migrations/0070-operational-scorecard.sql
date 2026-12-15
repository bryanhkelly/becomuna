\echo 'Becomuna forward migration 0070-operational-scorecard'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0069-site-operational-lifecycle'
      AND model_sha256='c6bad3166e9169be46c7e2162a2ef6e6ad3afab6114614a6492d4c50d5205e56'
      AND schema_sha256='526f1472a82ad0333efd4783c061771382d86a952c308effcd4517baa1b5dcfa'
  ) THEN
    RAISE EXCEPTION '0070-operational-scorecard requires the frozen 0069-site-operational-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0070-operational-scorecard'
  ) THEN
    RAISE EXCEPTION '0070-operational-scorecard is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0070-operational-scorecard.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0070-operational-scorecard',:'model_sha256',:'schema_sha256');

COMMIT;
