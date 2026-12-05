\echo 'Becomuna forward migration 0043-personal-calendar'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0042-personal-event-participation'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='6819e35328c0c5bf020737de3391f9955f5ac581dd320a036fb82e8e84b043eb'
  ) THEN
    RAISE EXCEPTION '0043-personal-calendar requires the frozen 0042-personal-event-participation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0043-personal-calendar'
  ) THEN
    RAISE EXCEPTION '0043-personal-calendar is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0043-personal-calendar.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0043-personal-calendar',:'model_sha256',:'schema_sha256');

COMMIT;
