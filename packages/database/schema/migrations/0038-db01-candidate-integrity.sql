\echo 'Becomuna forward migration 0038-db01-candidate-integrity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0037-db01-structural-integrity'
      AND model_sha256='604b4eeb317541171e5f54b4193cf2c2d9b08d06401e970ef274fadf77a8821c'
      AND schema_sha256='36807340783f1ca5315af7610dcd9f7307ecc601618be24c868219ad92f28f78'
  ) THEN
    RAISE EXCEPTION '0038-db01-candidate-integrity requires the frozen 0037-db01-structural-integrity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0038-db01-candidate-integrity'
  ) THEN
    RAISE EXCEPTION '0038-db01-candidate-integrity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0038-db01-candidate-integrity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0038-db01-candidate-integrity',:'model_sha256',:'schema_sha256');

COMMIT;
