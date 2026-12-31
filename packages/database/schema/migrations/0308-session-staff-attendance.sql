\echo 'Becomuna forward migration 0308-session-staff-attendance'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0307-first-program-reads'
      AND model_sha256='88c059913ea072483d38d8ac3ec8c79409578ffd7d0d2fc72a681378047fb987'
      AND schema_sha256='c031d49421c9ff16b418e5777f94ac287f797a36d4c659ff5ee0cac7a6d1398c'
  ) THEN
    RAISE EXCEPTION '0308-session-staff-attendance requires the 0307-first-program-reads ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0308-session-staff-attendance'
  ) THEN
    RAISE EXCEPTION '0308-session-staff-attendance is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0308-session-staff-attendance.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0308-session-staff-attendance',:'model_sha256',:'schema_sha256');

COMMIT;
