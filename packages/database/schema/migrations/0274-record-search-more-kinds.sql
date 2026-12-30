\echo 'Becomuna forward migration 0274-record-search-more-kinds'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0273-my-work-items'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='8b454321b106c79a3abad5b0e8cb33401010d88d89dc0446281896728e8ce615'
  ) THEN
    RAISE EXCEPTION '0274-record-search-more-kinds requires the 0273-my-work-items ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0274-record-search-more-kinds'
  ) THEN
    RAISE EXCEPTION '0274-record-search-more-kinds is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0274-record-search-more-kinds.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0274-record-search-more-kinds',:'model_sha256',:'schema_sha256');

COMMIT;
