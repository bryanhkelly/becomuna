\echo 'Becomuna forward migration 0183-site-launch-approval'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0182-curriculum-plan-release'
      AND model_sha256='6908878995ca210c19c86cd2547295a1ba778fe9f39c7ac505ed6a145e442c66'
      AND schema_sha256='6906770dbe27013964f42d257462dcd9098681dceb7a8b8de1ac5ac9cca02125'
  ) THEN
    RAISE EXCEPTION '0183-site-launch-approval requires the 0182-curriculum-plan-release ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0183-site-launch-approval'
  ) THEN
    RAISE EXCEPTION '0183-site-launch-approval is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0183-site-launch-approval.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0183-site-launch-approval',:'model_sha256',:'schema_sha256');

COMMIT;
