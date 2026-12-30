\echo 'Becomuna forward migration 0258-school-office-front-desk'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0257-end-wrong-parent-link'
      AND model_sha256='8177b843cda50f00234120e663291fce4259c0a0235ae9615ad1c941c7d1e1fc'
      AND schema_sha256='7ae78fbde87f4981f1dca9a08d1eb2c030d25c5c2a6b544ddf8c252681f8269e'
  ) THEN
    RAISE EXCEPTION '0258-school-office-front-desk requires the 0257-end-wrong-parent-link ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0258-school-office-front-desk'
  ) THEN
    RAISE EXCEPTION '0258-school-office-front-desk is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0258-school-office-front-desk.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0258-school-office-front-desk',:'model_sha256',:'schema_sha256');

COMMIT;
