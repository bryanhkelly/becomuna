\echo 'Becomuna forward migration 0017-claim-consent-bind'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0016-phase02-closure'
      AND model_sha256='e1fbf76c431f205ad42ebe4805f15076ce6ac8776cbb48c905890f9b21c97365'
      AND schema_sha256='656d351b41d1118d0991dac64750d6307c62339a6c4b497af21f43f057a3ee83'
  ) THEN
    RAISE EXCEPTION '0017-claim-consent-bind requires the frozen 0016-phase02-closure ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0017-claim-consent-bind'
  ) THEN
    RAISE EXCEPTION '0017-claim-consent-bind is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0017-claim-consent-bind.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0017-claim-consent-bind',:'model_sha256',:'schema_sha256');

COMMIT;
