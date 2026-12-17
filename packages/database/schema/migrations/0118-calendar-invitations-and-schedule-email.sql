\echo 'Becomuna forward migration 0118-calendar-invitations-and-schedule-email'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0117-public-website-time-zone'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='a8018c423a7beb0b4a9fc16b1dacf7dbc87aa5597c11f5268ba30efeb4c1f705'
  ) THEN
    RAISE EXCEPTION '0118-calendar-invitations-and-schedule-email requires the frozen 0117-public-website-time-zone ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0118-calendar-invitations-and-schedule-email'
  ) THEN
    RAISE EXCEPTION '0118-calendar-invitations-and-schedule-email is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0118-calendar-invitations-and-schedule-email.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0118-calendar-invitations-and-schedule-email',:'model_sha256',:'schema_sha256');

COMMIT;
