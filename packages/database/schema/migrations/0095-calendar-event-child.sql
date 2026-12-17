\echo 'Becomuna forward migration 0095-calendar-event-child'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0094-organization-settings'
      AND model_sha256='53c8773d513b5cf3230bfd64299c8dd278b3749dfbe0ccb5171f57b781c4d39b'
      AND schema_sha256='ffd1a3b8b13405ee61237a64ee32b153ae1a068f9e4663f70cb23df902788cf4'
  ) THEN
    RAISE EXCEPTION '0095-calendar-event-child requires the frozen 0094-organization-settings ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0095-calendar-event-child'
  ) THEN
    RAISE EXCEPTION '0095-calendar-event-child is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0095-calendar-event-child.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0095-calendar-event-child',:'model_sha256',:'schema_sha256');

COMMIT;
