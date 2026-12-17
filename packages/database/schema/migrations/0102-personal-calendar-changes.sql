\echo 'Becomuna forward migration 0102-personal-calendar-changes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0101-organization-events'
      AND model_sha256='e76052ad75704c23cfbef396a661d3e10aed46e9cb8c728b2ed91380817732b2'
      AND schema_sha256='d6767968db8aacadbd4b9324b55865d70f0ded63bffb115934bbf21e8863a9b0'
  ) THEN
    RAISE EXCEPTION '0102-personal-calendar-changes requires the frozen 0101-organization-events ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0102-personal-calendar-changes'
  ) THEN
    RAISE EXCEPTION '0102-personal-calendar-changes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0102-personal-calendar-changes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0102-personal-calendar-changes',:'model_sha256',:'schema_sha256');

COMMIT;
