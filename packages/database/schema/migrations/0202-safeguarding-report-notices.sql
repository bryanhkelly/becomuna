\echo 'Becomuna forward migration 0202-safeguarding-report-notices'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0200-staff-colleagues'
      AND model_sha256='1cd0de78aa86ce34f4712182155c0bde3f0261922f5ad3ddba62feaea8d62ae3'
      AND schema_sha256='ecbcb218b842191a2825faac7f3202fd6b57ba9e9d513a030c17b107cb789142'
  ) THEN
    RAISE EXCEPTION '0202-safeguarding-report-notices requires the 0200-staff-colleagues ledger row';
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
