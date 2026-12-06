\echo 'Becomuna forward migration 0064-instruction-participant-scope'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0063-managed-go-links'
      AND model_sha256='8ee99d35ed3101055536d78e45ed9d5d8d82dc8cb3cf1c3b390c0aee9dd3ca9b'
      AND schema_sha256='c447ca54ce2f069d4c19f82e5c8d278458108a3592aa9a63aaa263f5605caf1c'
  ) THEN
    RAISE EXCEPTION '0064-instruction-participant-scope requires the frozen 0063-managed-go-links ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0064-instruction-participant-scope'
  ) THEN
    RAISE EXCEPTION '0064-instruction-participant-scope is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0064-instruction-participant-scope.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0064-instruction-participant-scope',:'model_sha256',:'schema_sha256');

COMMIT;
