\echo 'Becomuna forward migration 0208-safety-alerts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0207-private-messages'
      AND model_sha256='6f4a375111bdf43c710ad3751228b642e9481526c35101f44950d7f622cfd5f1'
      AND schema_sha256='c5395f17e9088df6571f9da928094d9b5da87188fe88d8593c36ad0936c539ed'
  ) THEN
    RAISE EXCEPTION '0208-safety-alerts requires the 0207-private-messages ledger row';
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
