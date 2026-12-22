\echo 'Becomuna forward migration 0176-website-design-catalog'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0175-learning-requirement-automation'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='16b4d41da077e239a94a3672b5c4a714eb8dbeca27b8f8ed57341fe1a1baafec'
  ) THEN
    RAISE EXCEPTION '0176-website-design-catalog requires the 0175-learning-requirement-automation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0176-website-design-catalog'
  ) THEN
    RAISE EXCEPTION '0176-website-design-catalog is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0176-website-design-catalog.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0176-website-design-catalog',:'model_sha256',:'schema_sha256');

COMMIT;
