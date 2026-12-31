\echo 'Becomuna forward migration 0307-first-program-reads'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0306-classroom-connect-rooms'
      AND model_sha256='88c059913ea072483d38d8ac3ec8c79409578ffd7d0d2fc72a681378047fb987'
      AND schema_sha256='450dd58fc93eb00f1c8d32f3f1168162ac49a97e08cf6a1d0fb6a43dd7b9503c'
  ) THEN
    RAISE EXCEPTION '0307-first-program-reads requires the 0306-classroom-connect-rooms ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0307-first-program-reads'
  ) THEN
    RAISE EXCEPTION '0307-first-program-reads is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0307-first-program-reads.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0307-first-program-reads',:'model_sha256',:'schema_sha256');

COMMIT;
