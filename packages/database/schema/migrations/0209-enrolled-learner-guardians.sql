\echo 'Becomuna forward migration 0209-enrolled-learner-guardians'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0208-enrolled-learner-affiliation'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='02827900c0cda147b10b4f2d3a54f03dfd331b8d41592076721e731a6841ab4a'
  ) THEN
    RAISE EXCEPTION '0209-enrolled-learner-guardians requires the 0208-enrolled-learner-affiliation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0209-enrolled-learner-guardians'
  ) THEN
    RAISE EXCEPTION '0209-enrolled-learner-guardians is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0209-enrolled-learner-guardians.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0209-enrolled-learner-guardians',:'model_sha256',:'schema_sha256');

COMMIT;
