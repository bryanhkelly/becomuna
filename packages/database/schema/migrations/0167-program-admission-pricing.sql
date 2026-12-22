\echo 'Becomuna forward migration 0167-program-admission-pricing'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0166-program-calendar'
      AND model_sha256='dedc092ccd7dd71c57e81b30c322c9a55e49ce0083846c20f1af12520341557e'
      AND schema_sha256='2d9bc1dfef32509bbc759dba1d057ff9d363c4eef97d77d2a3228e70d42aaa8b'
  ) THEN
    RAISE EXCEPTION '0167-program-admission-pricing requires the 0166-program-calendar ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0167-program-admission-pricing'
  ) THEN
    RAISE EXCEPTION '0167-program-admission-pricing is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0167-program-admission-pricing.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0167-program-admission-pricing',:'model_sha256',:'schema_sha256');

COMMIT;
