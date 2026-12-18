\echo 'Becomuna forward migration 0128-session-security'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0127-calendar-sources-and-feeds'
      AND model_sha256='7df00df74f683d7d83dedcdfe43f2ba952ca591391e43a344125d8ef02df4369'
      AND schema_sha256='73bfe44e6e8a2091f50f9736d0932b8a94af8de2e767efa7e5601e0cae0716fa'
  ) THEN
    RAISE EXCEPTION '0128-session-security requires the 0127-calendar-sources-and-feeds ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0128-session-security'
  ) THEN
    RAISE EXCEPTION '0128-session-security is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0128-session-security.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0128-session-security',:'model_sha256',:'schema_sha256');

COMMIT;