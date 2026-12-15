\echo 'Becomuna forward migration 0087-learning-requirement-lifecycle-integration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0086-classroom-presentation-pairing'
      AND model_sha256='525e6d242c58780f09fbf1653398db237ec94f998dc4420cffe73aee338d71c9'
      AND schema_sha256='fa6c4e3a9d08cdf2ee7fbff6a7f3942513b976e9ded285205dba01320ab5cfce'
  ) THEN
    RAISE EXCEPTION '0087-learning-requirement-lifecycle-integration requires the frozen 0086-classroom-presentation-pairing ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0087-learning-requirement-lifecycle-integration'
  ) THEN
    RAISE EXCEPTION '0087-learning-requirement-lifecycle-integration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0087-learning-requirement-lifecycle-integration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0087-learning-requirement-lifecycle-integration',:'model_sha256',:'schema_sha256');

COMMIT;