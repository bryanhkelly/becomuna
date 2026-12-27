\echo 'Becomuna forward migration 0221-replay-and-policy-owner'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0220-family-tutoring'
      AND model_sha256='0e63945b829efc1493fd92f757725d6abd7f9e605209ba9bbb37cb721f520a4d'
      AND schema_sha256='39bac34b51ee7fd15ed20d7d42ad88de45d538493de263dd83c3f4de4364bbc2'
  ) THEN
    RAISE EXCEPTION '0221-replay-and-policy-owner requires the 0220-family-tutoring ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0221-replay-and-policy-owner'
  ) THEN
    RAISE EXCEPTION '0221-replay-and-policy-owner is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0221-replay-and-policy-owner.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0221-replay-and-policy-owner',:'model_sha256',:'schema_sha256');

COMMIT;
