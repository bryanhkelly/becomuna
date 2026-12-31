\echo 'Becomuna forward migration 0279-related-records-and-history'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0277-submitted-file-names'
      AND model_sha256='d7fefa18deaad862c1dfea4be4dd1d2bca802b2da9fd0890ccdf8db0bda6cd0d'
      AND schema_sha256='03297c257c6111da9849a8a6d6a3c4ab8ee44382185fca8ea6253c7a58a3576a'
  ) THEN
    RAISE EXCEPTION '0279-related-records-and-history requires the 0277-submitted-file-names ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0279-related-records-and-history'
  ) THEN
    RAISE EXCEPTION '0279-related-records-and-history is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0279-related-records-and-history.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0279-related-records-and-history',:'model_sha256',:'schema_sha256');

COMMIT;
