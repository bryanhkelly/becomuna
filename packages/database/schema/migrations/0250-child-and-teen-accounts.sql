\echo 'Becomuna forward migration 0250-child-and-teen-accounts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0249-alerts-name-the-sender'
      AND model_sha256='32c490ff78c2c90b6dd46007f58f967ece802845c8f65a68488ae248daf2a3ef'
      AND schema_sha256='28e752078618027aeb6d88c7180a4495f63b3ee548d6c319c49a4420094c0dc7'
  ) THEN
    RAISE EXCEPTION '0250-child-and-teen-accounts requires the 0249-alerts-name-the-sender ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0250-child-and-teen-accounts'
  ) THEN
    RAISE EXCEPTION '0250-child-and-teen-accounts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0250-child-and-teen-accounts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0250-child-and-teen-accounts',:'model_sha256',:'schema_sha256');

COMMIT;
