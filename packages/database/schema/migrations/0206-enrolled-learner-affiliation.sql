\echo 'Becomuna forward migration 0206-enrolled-learner-affiliation'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0205-attendance-learner-names'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='947de74bb6cec87f81211f4d141eae44a5ed6cd786db6c5a7c9c93c9f8018543'
  ) THEN
    RAISE EXCEPTION '0206-enrolled-learner-affiliation requires the 0205-attendance-learner-names ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0206-enrolled-learner-affiliation'
  ) THEN
    RAISE EXCEPTION '0206-enrolled-learner-affiliation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0206-enrolled-learner-affiliation.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0206-enrolled-learner-affiliation',:'model_sha256',:'schema_sha256');

COMMIT;
