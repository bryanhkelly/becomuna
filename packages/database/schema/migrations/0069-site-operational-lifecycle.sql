\echo 'Becomuna forward migration 0069-site-operational-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0068-launch-foundation'
      AND model_sha256='c6bad3166e9169be46c7e2162a2ef6e6ad3afab6114614a6492d4c50d5205e56'
      AND schema_sha256='e0b0f75d90bccbf4394ff0fdbf3885403adc9624e296066b81a842b60071aee4'
  ) THEN
    RAISE EXCEPTION '0069-site-operational-lifecycle requires the frozen 0068-launch-foundation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0069-site-operational-lifecycle'
  ) THEN
    RAISE EXCEPTION '0069-site-operational-lifecycle is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0069-site-operational-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0069-site-operational-lifecycle',:'model_sha256',:'schema_sha256');

COMMIT;
