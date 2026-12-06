\echo 'Becomuna forward migration 0057-report-cards-credentials'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0056-internal-communications'
      AND model_sha256='95faf771c7fa5d5a0e7bfaff2dc3088c773c3244e6a263d31ebe190d9d3a29a3'
      AND schema_sha256='40179a2d9e3a0dd256a9f136cd5f07d3969c62e9a56dc7190f64ad1255652593'
  ) THEN
    RAISE EXCEPTION '0057-report-cards-credentials requires the frozen 0056-internal-communications ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0057-report-cards-credentials'
  ) THEN
    RAISE EXCEPTION '0057-report-cards-credentials is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0057-report-cards-credentials.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0057-report-cards-credentials',:'model_sha256',:'schema_sha256');

COMMIT;
