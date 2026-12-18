\echo 'Becomuna forward migration 0144-site-signup'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0143-account-security-devices'
      AND model_sha256='c19ab4b7ca20877e77bfe6ac5662a4f5295ba5890f43c4cd270fe07b69797add'
      AND schema_sha256='451c778d8ed9cd9a9b399c1d9b9c28f32f45ca758ef43a4f2f5d82068caf90a7'
  ) THEN
    RAISE EXCEPTION '0144-site-signup requires the 0143-account-security-devices ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0144-site-signup'
  ) THEN
    RAISE EXCEPTION '0144-site-signup is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0144-site-signup.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0144-site-signup',:'model_sha256',:'schema_sha256');

COMMIT;
