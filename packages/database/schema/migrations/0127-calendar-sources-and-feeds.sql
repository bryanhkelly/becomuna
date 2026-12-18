\echo 'Becomuna forward migration 0127-calendar-sources-and-feeds'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0126-notification-quiet-hours'
      AND model_sha256='d1abcf81c1e3edced3d12c2f08430065b0e1044e024be1a6909023270ee39ff9'
      AND schema_sha256='6f0248f2f73b036f93685113b49d41ab2d57583bd96bc3a7c7730c313e57e760'
  ) THEN
    RAISE EXCEPTION '0127-calendar-sources-and-feeds requires the frozen 0126-notification-quiet-hours ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0127-calendar-sources-and-feeds'
  ) THEN
    RAISE EXCEPTION '0127-calendar-sources-and-feeds is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0127-calendar-sources-and-feeds.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0127-calendar-sources-and-feeds',:'model_sha256',:'schema_sha256');

COMMIT;
