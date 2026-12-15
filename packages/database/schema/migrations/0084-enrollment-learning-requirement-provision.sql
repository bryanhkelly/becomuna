\echo 'Becomuna forward migration 0084-enrollment-learning-requirement-provision'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0083-admission-offer-conditions'
      AND model_sha256='525e6d242c58780f09fbf1653398db237ec94f998dc4420cffe73aee338d71c9'
      AND schema_sha256='683720ea2e0b5aab3c04dbb29b551b463fe61ae1ed1ebda32f8801de583020c9'
  ) THEN
    RAISE EXCEPTION '0084-enrollment-learning-requirement-provision requires the frozen 0083-admission-offer-conditions ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0084-enrollment-learning-requirement-provision'
  ) THEN
    RAISE EXCEPTION '0084-enrollment-learning-requirement-provision is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0084-enrollment-learning-requirement-provision.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0084-enrollment-learning-requirement-provision',:'model_sha256',:'schema_sha256');

COMMIT;