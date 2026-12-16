\echo 'Becomuna forward migration 0094-institutional-administration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0093-instruction-session-supervision-reads'
      AND model_sha256='864e778d1e69ce3684a64f2ab884ad2e004c7b2f8bfeb014f6988a27de0b476d'
      AND schema_sha256='fa9053f87df472a971fafcf444959d917935d3faf79f53a124094012c5e11a2b'
  ) THEN
    RAISE EXCEPTION '0094-institutional-administration requires the frozen 0093-instruction-session-supervision-reads ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0094-institutional-administration'
  ) THEN
    RAISE EXCEPTION '0094-institutional-administration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0094-institutional-administration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0094-institutional-administration',:'model_sha256',:'schema_sha256');

COMMIT;
