\echo 'Becomuna forward migration 0312-prior-learning'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0311-course-details'
      AND model_sha256='50ffdc4222397cc548cd2fe45b54f5699b4255db5a90d58e69c33687a7797709'
      AND schema_sha256='e7e7fec563032edebc49d6d6f3107512334186c744e0799a37c46b6d7c901766'
  ) THEN
    RAISE EXCEPTION '0312-prior-learning requires the 0311-course-details ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0312-prior-learning'
  ) THEN
    RAISE EXCEPTION '0312-prior-learning is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0312-prior-learning.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0312-prior-learning',:'model_sha256',:'schema_sha256');

COMMIT;
