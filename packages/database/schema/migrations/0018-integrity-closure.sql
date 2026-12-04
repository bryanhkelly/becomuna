\echo 'Becomuna forward migration 0018-integrity-closure'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0017-claim-consent-bind'
      AND model_sha256='e1fbf76c431f205ad42ebe4805f15076ce6ac8776cbb48c905890f9b21c97365'
      AND schema_sha256='6a582266c5fbb24abb00729e5bdc2f19158e6b078dfa50d9e7e90bd160f5d1b4'
  ) THEN
    RAISE EXCEPTION '0018-integrity-closure requires the frozen 0017-claim-consent-bind ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0018-integrity-closure'
  ) THEN
    RAISE EXCEPTION '0018-integrity-closure is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0018-integrity-closure.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0018-integrity-closure',:'model_sha256',:'schema_sha256');

COMMIT;
