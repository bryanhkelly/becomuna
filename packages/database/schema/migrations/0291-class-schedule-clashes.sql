\echo 'Becomuna forward migration 0291-class-schedule-clashes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0290-curriculum-purchase-refunds'
      AND model_sha256='384c0dde34fb2afb161f6c456ca81f7c5208de05ecc914a02c92378660996612'
      AND schema_sha256='86cd00749b7334048dddca0a28a7bd1d28a9911b263cccf369782ad1f1e4dc89'
  ) THEN
    RAISE EXCEPTION '0291-class-schedule-clashes requires the 0290-curriculum-purchase-refunds ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0291-class-schedule-clashes'
  ) THEN
    RAISE EXCEPTION '0291-class-schedule-clashes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0291-class-schedule-clashes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0291-class-schedule-clashes',:'model_sha256',:'schema_sha256');

COMMIT;
