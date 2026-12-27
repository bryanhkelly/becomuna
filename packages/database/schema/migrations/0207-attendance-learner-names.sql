\echo 'Becomuna forward migration 0207-attendance-learner-names'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0206-safeguarding-report-notices'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='5ae11af7b943d354504040e1f818806915cb9473ceb52ede4faa4d975229ba59'
  ) THEN
    RAISE EXCEPTION '0207-attendance-learner-names requires the 0206-safeguarding-report-notices ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0207-attendance-learner-names'
  ) THEN
    RAISE EXCEPTION '0207-attendance-learner-names is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0207-attendance-learner-names.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0207-attendance-learner-names',:'model_sha256',:'schema_sha256');

COMMIT;
