\echo 'Becomuna forward migration 0166-program-calendar'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0165-program-rules'
      AND model_sha256='0bb860081dfbd3349dc64cdd717b741749a6ef65c6df036da6ad194abeb3c24f'
      AND schema_sha256='0a85b024423690be6bbb9a65805bc87eea87216e3b831eaa27b520441afd9168'
  ) THEN
    RAISE EXCEPTION '0166-program-calendar requires the 0165-program-rules ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0166-program-calendar'
  ) THEN
    RAISE EXCEPTION '0166-program-calendar is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0166-program-calendar.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0166-program-calendar',:'model_sha256',:'schema_sha256');

COMMIT;
