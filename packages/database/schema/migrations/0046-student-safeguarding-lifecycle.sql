\echo 'Becomuna forward migration 0046-student-safeguarding-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0045-classroom-polls'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='901e6bba78d1fe8350092b6928b8cc38d6cdaa3263792a4bddc89a9c88b0be20'
  ) THEN
    RAISE EXCEPTION '0046-student-safeguarding-lifecycle requires the frozen 0045-classroom-polls ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0046-student-safeguarding-lifecycle'
  ) THEN
    RAISE EXCEPTION '0046-student-safeguarding-lifecycle is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0046-student-safeguarding-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0046-student-safeguarding-lifecycle',:'model_sha256',:'schema_sha256');

COMMIT;
