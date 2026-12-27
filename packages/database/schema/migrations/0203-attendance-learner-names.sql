\echo 'Becomuna forward migration 0203-attendance-learner-names'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0202-safeguarding-report-notices'
      AND model_sha256='76a8b04f8a48b49cdff6824a7a6a4b8422f6ea9dfc189beb5f17b55d4a9ed234'
      AND schema_sha256='fd8c2c33857066570abd97b8972f28e152ad66a4c32571c20a67748ef6181c18'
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
