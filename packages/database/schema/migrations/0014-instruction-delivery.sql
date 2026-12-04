\echo 'Becomuna forward migration 0014-instruction-delivery'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0013-ws05-conference-lifecycle'
      AND model_sha256 = '9260188a7ad288366cb4f90c3e7388947e853d83281ba397c4b8247fe0c47eb9'
      AND schema_sha256 = '1556551e0f5377e118f4bfe237a01107480dbce91873f52453df56183d4bd78c'
  ) THEN
    RAISE EXCEPTION '0014-instruction-delivery requires the frozen 0013-ws05-conference-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version = '0014-instruction-delivery'
  ) THEN
    RAISE EXCEPTION '0014-instruction-delivery is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0014-instruction-delivery.sql

INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
VALUES ('0014-instruction-delivery', :'model_sha256', :'schema_sha256');

COMMIT;
