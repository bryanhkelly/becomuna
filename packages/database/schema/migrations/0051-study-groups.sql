\echo 'Becomuna forward migration 0051-study-groups'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0050-student-care-operations'
      AND model_sha256='9cbea6cfa3a86e936de354dd981bbade119e5fcb4d83522f7c499701add789fc'
      AND schema_sha256='d20208a8c2c7b9cc281439b596cec9858aa3a8945b4b5eb0f9e24469fdad4529'
  ) THEN
    RAISE EXCEPTION '0051-study-groups requires the frozen 0050-student-care-operations ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0051-study-groups'
  ) THEN
    RAISE EXCEPTION '0051-study-groups is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0051-study-groups.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0051-study-groups',:'model_sha256',:'schema_sha256');

COMMIT;
