\echo 'Becomuna forward migration 0206-safeguarding-report-notices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0205-marketplace-for-sites'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='a451c8860f98a844d1abffe0e5f2d676530719177c52b7d1369586240da8c02a'
  ) THEN
    RAISE EXCEPTION '0206-safeguarding-report-notices requires the 0205-marketplace-for-sites ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0206-safeguarding-report-notices'
  ) THEN
    RAISE EXCEPTION '0206-safeguarding-report-notices is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0206-safeguarding-report-notices.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0206-safeguarding-report-notices',:'model_sha256',:'schema_sha256');

COMMIT;
