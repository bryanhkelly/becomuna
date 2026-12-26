\echo 'Becomuna forward migration 0184-site-launch-approval-reads'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0183-site-launch-approval'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='a3d8602d87515538807ec23111757476c37448b14618bece4e13a39c90724a2a'
  ) THEN
    RAISE EXCEPTION '0184-site-launch-approval-reads requires the 0183-site-launch-approval ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0184-site-launch-approval-reads'
  ) THEN
    RAISE EXCEPTION '0184-site-launch-approval-reads is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0184-site-launch-approval-reads.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0184-site-launch-approval-reads',:'model_sha256',:'schema_sha256');

COMMIT;
