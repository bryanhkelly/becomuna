\echo 'Becomuna forward migration 0204-safeguarding-report-notices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0203-site-approval-covers-programs'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='eead5f37e4ace17edfeca761bff04fb558f04f1cb2a0c7f1b56ac54338446add'
  ) THEN
    RAISE EXCEPTION '0204-safeguarding-report-notices requires the 0203-site-approval-covers-programs ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0204-safeguarding-report-notices'
  ) THEN
    RAISE EXCEPTION '0204-safeguarding-report-notices is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0204-safeguarding-report-notices.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0204-safeguarding-report-notices',:'model_sha256',:'schema_sha256');

COMMIT;
