\echo 'Becomuna forward migration 0303-prospect-follow-up'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0302-teaching-follow-up'
      AND model_sha256='b7ec6361f08a5225af0f46a55d1a34977185068c4a23e02a80b1e288b08562bc'
      AND schema_sha256='5a5565aeba246e972df734647a337bd4839620bf0b4ffbfbea6239a97afe25cf'
  ) THEN
    RAISE EXCEPTION '0303-prospect-follow-up requires the 0302-teaching-follow-up ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0303-prospect-follow-up'
  ) THEN
    RAISE EXCEPTION '0303-prospect-follow-up is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0303-prospect-follow-up.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0303-prospect-follow-up',:'model_sha256',:'schema_sha256');

COMMIT;
