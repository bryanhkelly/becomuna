\echo 'Becomuna forward migration 0202-safeguarding-report-notices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0201-class-completion'
      AND model_sha256='76a8b04f8a48b49cdff6824a7a6a4b8422f6ea9dfc189beb5f17b55d4a9ed234'
      AND schema_sha256='7b51c1ff1674c77a9932cb59f0fb9301887be074149409b55740aaf7b9090c02'
  ) THEN
    RAISE EXCEPTION '0202-safeguarding-report-notices requires the 0201-class-completion ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0202-safeguarding-report-notices'
  ) THEN
    RAISE EXCEPTION '0202-safeguarding-report-notices is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0202-safeguarding-report-notices.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0202-safeguarding-report-notices',:'model_sha256',:'schema_sha256');

COMMIT;
