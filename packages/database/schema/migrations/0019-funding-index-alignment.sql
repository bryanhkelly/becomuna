\echo 'Becomuna forward migration 0019-funding-index-alignment'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0018-integrity-closure'
      AND model_sha256='e1fbf76c431f205ad42ebe4805f15076ce6ac8776cbb48c905890f9b21c97365'
      AND schema_sha256='ce1017fcb80d245d05ddb2fc005b615568007dcfe17e4c754b811b89cd3d1ad4'
  ) THEN
    RAISE EXCEPTION '0019-funding-index-alignment requires the frozen 0018-integrity-closure ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0019-funding-index-alignment'
  ) THEN
    RAISE EXCEPTION '0019-funding-index-alignment is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0019-funding-index-alignment.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0019-funding-index-alignment',:'model_sha256',:'schema_sha256');

COMMIT;
