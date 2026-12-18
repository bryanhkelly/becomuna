\echo 'Becomuna forward migration 0120-calendar-invitations-and-schedule-email'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0119-class-age-policy'
      AND model_sha256='ee4349a6f036e2871ae8004f3d384b1be305a80e674363e1ed59ae98201d875f'
      AND schema_sha256='cde143a7b314a842da37e70b8be10ec8714344d928fd7d84e902305aa7ca1e03'
  ) THEN
    RAISE EXCEPTION '0120-calendar-invitations-and-schedule-email requires the frozen 0119-class-age-policy ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0120-calendar-invitations-and-schedule-email'
  ) THEN
    RAISE EXCEPTION '0120-calendar-invitations-and-schedule-email is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0120-calendar-invitations-and-schedule-email.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0120-calendar-invitations-and-schedule-email',:'model_sha256',:'schema_sha256');

COMMIT;
