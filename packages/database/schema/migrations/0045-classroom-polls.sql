\echo 'Becomuna forward migration 0045-classroom-polls'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0044-classroom-connect-lifecycle'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='cd12054da04aec2a539ad5720bd08770c15b9ff0e35564ee7c77edae70d6a31a'
  ) THEN
    RAISE EXCEPTION '0045-classroom-polls requires the frozen 0044-classroom-connect-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0045-classroom-polls'
  ) THEN
    RAISE EXCEPTION '0045-classroom-polls is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0045-classroom-polls.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0045-classroom-polls',:'model_sha256',:'schema_sha256');

COMMIT;
