\echo 'Becomuna forward migration 0248-privileged-role-eligibility'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0247-participation-by-location'
      AND model_sha256='32c490ff78c2c90b6dd46007f58f967ece802845c8f65a68488ae248daf2a3ef'
      AND schema_sha256='30b3b6256b462d7b15793939c05d8a1f276220076fe2d329ac3efe73b2332fe5'
  ) THEN
    RAISE EXCEPTION '0248-privileged-role-eligibility requires the 0247-participation-by-location ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0248-privileged-role-eligibility'
  ) THEN
    RAISE EXCEPTION '0248-privileged-role-eligibility is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0248-privileged-role-eligibility.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0248-privileged-role-eligibility',:'model_sha256',:'schema_sha256');

COMMIT;
