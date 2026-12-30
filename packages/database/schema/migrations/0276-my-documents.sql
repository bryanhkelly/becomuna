\echo 'Becomuna forward migration 0276-my-documents'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0275-messages-about-records'
      AND model_sha256='d7fefa18deaad862c1dfea4be4dd1d2bca802b2da9fd0890ccdf8db0bda6cd0d'
      AND schema_sha256='670b5a05dd94a245a072135d0f62004dbea647a06b7402d5a92d13b7c198b75b'
  ) THEN
    RAISE EXCEPTION '0276-my-documents requires the 0275-messages-about-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0276-my-documents'
  ) THEN
    RAISE EXCEPTION '0276-my-documents is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0276-my-documents.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0276-my-documents',:'model_sha256',:'schema_sha256');

COMMIT;
