\echo 'Becomuna forward migration 0204-enrolled-learner-affiliation'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0203-attendance-learner-names'
      AND model_sha256='76a8b04f8a48b49cdff6824a7a6a4b8422f6ea9dfc189beb5f17b55d4a9ed234'
      AND schema_sha256='ee54f5cd270de9244c383fc21391975a7823686efdd14a50a0355a2c41f8343d'
  ) THEN
    RAISE EXCEPTION '0204-enrolled-learner-affiliation requires the 0203-attendance-learner-names ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0204-enrolled-learner-affiliation'
  ) THEN
    RAISE EXCEPTION '0204-enrolled-learner-affiliation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0204-enrolled-learner-affiliation.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0204-enrolled-learner-affiliation',:'model_sha256',:'schema_sha256');

COMMIT;
