\echo 'Becomuna forward migration 0075-indexed-learning-lookups'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0074-ai-job-execution-durability'
      AND model_sha256='be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a'
      AND schema_sha256='84cf3b076958e6c9125326cd0042f606a62506f5821cb4eb142b40ce5a9dbbd1'
  ) THEN
    RAISE EXCEPTION '0075-indexed-learning-lookups requires the frozen 0074-ai-job-execution-durability ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0075-indexed-learning-lookups'
  ) THEN
    RAISE EXCEPTION '0075-indexed-learning-lookups is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0075-indexed-learning-lookups.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0075-indexed-learning-lookups',:'model_sha256',:'schema_sha256');

COMMIT;
