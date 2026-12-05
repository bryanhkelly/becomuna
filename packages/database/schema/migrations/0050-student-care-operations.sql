\echo 'Becomuna forward migration 0050-student-care-operations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0049-classroom-heartbeat'
      AND model_sha256='9cbea6cfa3a86e936de354dd981bbade119e5fcb4d83522f7c499701add789fc'
      AND schema_sha256='2bfc095098360795359ac93ea5fcec6a3f3d02b0ef871dfff90fcc1eaae53b3c'
  ) THEN
    RAISE EXCEPTION '0050-student-care-operations requires the frozen 0049-classroom-heartbeat ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0050-student-care-operations'
  ) THEN
    RAISE EXCEPTION '0050-student-care-operations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0050-student-care-operations.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0050-student-care-operations',:'model_sha256',:'schema_sha256');

COMMIT;
