\echo 'Becomuna forward migration 0306-classroom-connect-rooms'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0305-writing-help'
      AND model_sha256='88c059913ea072483d38d8ac3ec8c79409578ffd7d0d2fc72a681378047fb987'
      AND schema_sha256='1f438892cad1c6b808652d6b1e0c3117946ed594531a26e502691d1e08eca8da'
  ) THEN
    RAISE EXCEPTION '0306-classroom-connect-rooms requires the 0305-writing-help ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0306-classroom-connect-rooms'
  ) THEN
    RAISE EXCEPTION '0306-classroom-connect-rooms is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0306-classroom-connect-rooms.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0306-classroom-connect-rooms',:'model_sha256',:'schema_sha256');

COMMIT;
