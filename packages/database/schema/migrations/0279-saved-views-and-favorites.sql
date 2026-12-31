\echo 'Becomuna forward migration 0279-saved-views-and-favorites'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0278-related-records-and-history'
      AND model_sha256='d7fefa18deaad862c1dfea4be4dd1d2bca802b2da9fd0890ccdf8db0bda6cd0d'
      AND schema_sha256='a6d2a27d2e0dd3f6231ccc5d004a98a8ec704c83622d38c02b9b2208fefc7ce7'
  ) THEN
    RAISE EXCEPTION '0279-saved-views-and-favorites requires the 0278-related-records-and-history ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0279-saved-views-and-favorites'
  ) THEN
    RAISE EXCEPTION '0279-saved-views-and-favorites is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0279-saved-views-and-favorites.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0279-saved-views-and-favorites',:'model_sha256',:'schema_sha256');

COMMIT;
