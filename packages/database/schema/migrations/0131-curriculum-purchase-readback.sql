\echo 'Becomuna forward migration 0131-curriculum-purchase-readback'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0130-classroom-roster-departures'
      AND model_sha256='9e8590383003b6b8fc966a6e18a33ccec6efe6f39d41b015af1f4615662b6d65'
      AND schema_sha256='f315b0e97f276e02b4d85c31872d6edf74d63158923a9e9967421f6f1bffe254'
  ) THEN
    RAISE EXCEPTION '0131-curriculum-purchase-readback requires the 0130-classroom-roster-departures ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0131-curriculum-purchase-readback'
  ) THEN
    RAISE EXCEPTION '0131-curriculum-purchase-readback is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0131-curriculum-purchase-readback.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0131-curriculum-purchase-readback',:'model_sha256',:'schema_sha256');

COMMIT;