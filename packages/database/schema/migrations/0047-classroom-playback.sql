\echo 'Becomuna forward migration 0047-classroom-playback'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0046-student-safeguarding-lifecycle'
      AND model_sha256='b122b7954c61d4a610d006ed18c5e665b0063d6f01f3ccda64d8c5537628f1a3'
      AND schema_sha256='002ff0ba4eca1291d84509d66612d9d10839843db93abaa9dce5ccf4974ca0e8'
  ) THEN
    RAISE EXCEPTION '0047-classroom-playback requires the frozen 0046-student-safeguarding-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0047-classroom-playback'
  ) THEN
    RAISE EXCEPTION '0047-classroom-playback is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0047-classroom-playback.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0047-classroom-playback',:'model_sha256',:'schema_sha256');

COMMIT;
