\echo 'Becomuna forward migration 0044-classroom-connect-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0043-personal-calendar'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='c8007337f2f007b14998a35a139e24816f38db20c966871c4795ce0e3e672ec9'
  ) THEN
    RAISE EXCEPTION '0044-classroom-connect-lifecycle requires the frozen 0043-personal-calendar ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0044-classroom-connect-lifecycle'
  ) THEN
    RAISE EXCEPTION '0044-classroom-connect-lifecycle is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0044-classroom-connect-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0044-classroom-connect-lifecycle',:'model_sha256',:'schema_sha256');

COMMIT;
