\echo 'Becomuna forward migration 0042-personal-event-participation'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0041-resource-grants-meeting-launch'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='887ca5d1362414ce97a2bfce0ce4fde57667a3cf96dd0350d88d5566ec0dea87'
  ) THEN
    RAISE EXCEPTION '0042-personal-event-participation requires the frozen 0041-resource-grants-meeting-launch ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0042-personal-event-participation'
  ) THEN
    RAISE EXCEPTION '0042-personal-event-participation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0042-personal-event-participation.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0042-personal-event-participation',:'model_sha256',:'schema_sha256');

COMMIT;
