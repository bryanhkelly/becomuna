\echo 'Becomuna forward migration 0314-registration-policies'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0313-first-program'
      AND model_sha256='cf680ae98f519ada003fab7af056bf62cabb7819ad72a38c44c16e96769a3186'
      AND schema_sha256='f38f8b92d0f6de250b19bec704e5c59882fef6584cbce9117c09f5a9cc3be026'
  ) THEN
    RAISE EXCEPTION '0314-registration-policies requires the 0313-first-program ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0314-registration-policies'
  ) THEN
    RAISE EXCEPTION '0314-registration-policies is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0314-registration-policies.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0314-registration-policies',:'model_sha256',:'schema_sha256');

COMMIT;
