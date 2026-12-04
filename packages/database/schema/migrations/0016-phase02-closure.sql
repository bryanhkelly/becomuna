\echo 'Becomuna forward migration 0016-phase02-closure'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0015-ws06-launch'
      AND model_sha256='372686ff0985693c9d74c91de512c8590b5bbd0e18577ec432755c5b77506b37'
      AND schema_sha256='48f9fab1cd670ceb4a34231e01e12aecee246b639acd20fb91f2193389df1204'
  ) THEN
    RAISE EXCEPTION '0016-phase02-closure requires the frozen 0015-ws06-launch ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0016-phase02-closure'
  ) THEN
    RAISE EXCEPTION '0016-phase02-closure is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0016-phase02-closure.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0016-phase02-closure',:'model_sha256',:'schema_sha256');

COMMIT;
