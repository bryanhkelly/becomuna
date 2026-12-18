\echo 'Becomuna forward migration 0126-notification-quiet-hours'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0125-commerce-dispute-aware-payouts'
      AND model_sha256='a93918cbb2057cfb21bd9aefbdc69ae8cbde571f1848de51132620ae83fa11d4'
      AND schema_sha256='e92badeed6fcc74c928f809e45aec798648b4c6fdf2ea9033e8259838700fde6'
  ) THEN
    RAISE EXCEPTION '0126-notification-quiet-hours requires the 0125-commerce-dispute-aware-payouts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0126-notification-quiet-hours'
  ) THEN
    RAISE EXCEPTION '0126-notification-quiet-hours is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0126-notification-quiet-hours.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0126-notification-quiet-hours',:'model_sha256',:'schema_sha256');

COMMIT;