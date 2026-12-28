\echo 'Becomuna forward migration 0227-teaching-and-learning'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0226-admission-records'
      AND model_sha256='58c3672e82ea0c8b13e4021fff7adeaac2d2be7f9910096b9629270aa6e80a51'
      AND schema_sha256='51a5ce7d45f2c9694d3ac29ad3a4bc48832087723917908efb92428de79dd629'
  ) THEN
    RAISE EXCEPTION '0227-teaching-and-learning requires the 0226-admission-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0227-teaching-and-learning'
  ) THEN
    RAISE EXCEPTION '0227-teaching-and-learning is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0227-teaching-and-learning.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0227-teaching-and-learning',:'model_sha256',:'schema_sha256');

COMMIT;
