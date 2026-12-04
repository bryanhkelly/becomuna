\echo 'Becomuna forward migration 0015-ws06-launch'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0014-instruction-delivery'
      AND model_sha256='9260188a7ad288366cb4f90c3e7388947e853d83281ba397c4b8247fe0c47eb9'
      AND schema_sha256='68eb760a7f516a9da1c996e06d4d6b98ae0013bd1486cf26c39c8dd356833d5a'
  ) THEN
    RAISE EXCEPTION '0015-ws06-launch requires the frozen 0014-instruction-delivery ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0015-ws06-launch'
  ) THEN
    RAISE EXCEPTION '0015-ws06-launch is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0015-ws06-launch.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0015-ws06-launch',:'model_sha256',:'schema_sha256');

COMMIT;
