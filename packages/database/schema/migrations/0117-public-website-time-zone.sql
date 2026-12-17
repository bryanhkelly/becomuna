\echo 'Becomuna forward migration 0117-public-website-time-zone'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0116-classroom-safe-pickup'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='9b36af519cfcd0c820e8d2586fd382eae7b10cdc0bcf937efc30e49348cd911c'
  ) THEN
    RAISE EXCEPTION '0117-public-website-time-zone requires the 0116-classroom-safe-pickup ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0117-public-website-time-zone'
  ) THEN
    RAISE EXCEPTION '0117-public-website-time-zone is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0117-public-website-time-zone.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0117-public-website-time-zone',:'model_sha256',:'schema_sha256');

COMMIT;