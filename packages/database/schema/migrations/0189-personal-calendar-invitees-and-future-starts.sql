\echo 'Becomuna forward migration 0189-personal-calendar-invitees-and-future-starts'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0188-website-design-catalog-1-19'
      AND model_sha256='f588de688118eda4ed4f4e65224b19c61952e2a762d13018f2b39ce5b279da20'
      AND schema_sha256='6a3fbde7244fc32bcfcf7530b96c5fcb8b04bf8c4d26eb513c42f300bdfab6e4'
  ) THEN
    RAISE EXCEPTION '0189-personal-calendar-invitees-and-future-starts requires the 0188-website-design-catalog-1-19 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0189-personal-calendar-invitees-and-future-starts'
  ) THEN
    RAISE EXCEPTION '0189-personal-calendar-invitees-and-future-starts is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0189-personal-calendar-invitees-and-future-starts.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0189-personal-calendar-invitees-and-future-starts',:'model_sha256',:'schema_sha256');

COMMIT;
