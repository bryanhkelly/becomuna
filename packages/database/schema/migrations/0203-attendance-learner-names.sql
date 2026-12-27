\echo 'Becomuna forward migration 0203-attendance-learner-names'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0202-safeguarding-report-notices'
      AND model_sha256='1cd0de78aa86ce34f4712182155c0bde3f0261922f5ad3ddba62feaea8d62ae3'
      AND schema_sha256='671decd38164b54d58c541f0e9496112ea9358c0860005b5e3fb7164adf2ea17'
  ) THEN
    RAISE EXCEPTION '0203-attendance-learner-names requires the 0202-safeguarding-report-notices ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0203-attendance-learner-names'
  ) THEN
    RAISE EXCEPTION '0203-attendance-learner-names is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0203-attendance-learner-names.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0203-attendance-learner-names',:'model_sha256',:'schema_sha256');

COMMIT;
