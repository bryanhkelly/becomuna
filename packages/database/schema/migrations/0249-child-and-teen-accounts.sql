\echo 'Becomuna forward migration 0249-child-and-teen-accounts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0248-privileged-role-eligibility'
      AND model_sha256='32c490ff78c2c90b6dd46007f58f967ece802845c8f65a68488ae248daf2a3ef'
      AND schema_sha256='a5312731fc46b025b6d57b90dc9223e9bec46ea0619e0b6cb26fe3092b3383e1'
  ) THEN
    RAISE EXCEPTION '0249-child-and-teen-accounts requires the 0248-privileged-role-eligibility ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0249-child-and-teen-accounts'
  ) THEN
    RAISE EXCEPTION '0249-child-and-teen-accounts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0249-child-and-teen-accounts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0249-child-and-teen-accounts',:'model_sha256',:'schema_sha256');

COMMIT;
