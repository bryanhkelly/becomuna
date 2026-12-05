\echo 'Becomuna forward migration 0039-db01-field-trip-scope'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0038-db01-candidate-integrity'
      AND model_sha256='276d67d76a365529639176b197faa685d906f31b9e557f001b5031a4fae6be80'
      AND schema_sha256='97a8e3315cafad67016ac281a72529190140a14abf3f614f8923fec0aab98b77'
  ) THEN
    RAISE EXCEPTION '0039-db01-field-trip-scope requires the frozen 0038-db01-candidate-integrity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0039-db01-field-trip-scope'
  ) THEN
    RAISE EXCEPTION '0039-db01-field-trip-scope is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0039-db01-field-trip-scope.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0039-db01-field-trip-scope',:'model_sha256',:'schema_sha256');

COMMIT;
