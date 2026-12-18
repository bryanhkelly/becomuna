\echo 'Becomuna forward migration 0121-calendar-sources-and-feeds'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0120-calendar-invitations-and-schedule-email'
      AND model_sha256='ee4349a6f036e2871ae8004f3d384b1be305a80e674363e1ed59ae98201d875f'
      AND schema_sha256='d86cb43cd39824645f1b0acf7d5b48e3c5738c53d14971a058122f4411294c35'
  ) THEN
    RAISE EXCEPTION '0121-calendar-sources-and-feeds requires the frozen 0120-calendar-invitations-and-schedule-email ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0121-calendar-sources-and-feeds'
  ) THEN
    RAISE EXCEPTION '0121-calendar-sources-and-feeds is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0121-calendar-sources-and-feeds.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0121-calendar-sources-and-feeds',:'model_sha256',:'schema_sha256');

COMMIT;
