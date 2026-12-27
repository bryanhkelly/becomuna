\echo 'Becomuna forward migration 0208-safety-alerts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0208-safety-alerts'
      AND model_sha256='f8313cf850ce774b26b020d578adf8fd8fc98b72dcdb3f26b74a062de2b70854'
      AND schema_sha256='c5395f17e9088df6571f9da928094d9b5da87188fe88d8593c36ad0936c539ed'
  ) THEN
    RAISE EXCEPTION '0208-safety-alerts requires the 0208-safety-alerts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0208-safety-alerts'
  ) THEN
    RAISE EXCEPTION '0208-safety-alerts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0208-safety-alerts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0208-safety-alerts',:'model_sha256',:'schema_sha256');

COMMIT;
