\echo 'Becomuna forward migration 0261-credential-verification'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0260-gradebook-rubrics'
      AND model_sha256='dc8b96d7b29240be3b10c7b95c0258f0878f581c8c6130c85d51ac217c894bbc'
      AND schema_sha256='89293cc4a626f5887893fbea385412e3c727391c3ad28c50d75cb8a2e52b08b8'
  ) THEN
    RAISE EXCEPTION '0261-credential-verification requires the 0260-gradebook-rubrics ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0261-credential-verification'
  ) THEN
    RAISE EXCEPTION '0261-credential-verification is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0261-credential-verification.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0261-credential-verification',:'model_sha256',:'schema_sha256');

COMMIT;
