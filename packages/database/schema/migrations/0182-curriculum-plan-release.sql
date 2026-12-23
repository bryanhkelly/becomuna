\echo 'Becomuna forward migration 0182-curriculum-plan-release'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0181-site-story'
      AND model_sha256='6908878995ca210c19c86cd2547295a1ba778fe9f39c7ac505ed6a145e442c66'
      AND schema_sha256='348ae4e7eff35990d71b59e1ad4c7a40f53fd964ee39f801592e0237c761d96d'
  ) THEN
    RAISE EXCEPTION '0182-curriculum-plan-release requires the 0181-site-story ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0182-curriculum-plan-release'
  ) THEN
    RAISE EXCEPTION '0182-curriculum-plan-release is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0182-curriculum-plan-release.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0182-curriculum-plan-release',:'model_sha256',:'schema_sha256');

COMMIT;
