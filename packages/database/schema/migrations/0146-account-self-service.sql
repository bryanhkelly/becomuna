\echo 'Becomuna forward migration 0146-account-self-service'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0145-retire-calendar-activity-identifiers'
      AND model_sha256='75c29fc822c138c25faa1cf738edd5673992e72f10b5e65e953070a21fe14dc5'
      AND schema_sha256='c5e32f166b143eb085ef431e8591e9b1edd24f64a9b6a625f020d8ce22543ade'
  ) THEN
    RAISE EXCEPTION '0146-account-self-service requires the 0145-retire-calendar-activity-identifiers ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0146-account-self-service'
  ) THEN
    RAISE EXCEPTION '0146-account-self-service is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0146-account-self-service.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0146-account-self-service',:'model_sha256',:'schema_sha256');

COMMIT;
