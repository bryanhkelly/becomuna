\echo 'Becomuna forward migration 0312-prior-learning'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0311-course-details'
      AND model_sha256='88c059913ea072483d38d8ac3ec8c79409578ffd7d0d2fc72a681378047fb987'
      AND schema_sha256='e00624e29dcd6434612b27e7fd99c0ea31c905cf8bda44b39e4a25675cbf0ef5'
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
