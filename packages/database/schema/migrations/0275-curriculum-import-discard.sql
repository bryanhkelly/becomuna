\echo 'Becomuna forward migration 0275-curriculum-import-discard'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0274-record-search-more-kinds'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='a63403f676da676e25bc91fc269c33d4ca23a60d2b56bd2bc02e13c3ca7a3abb'
  ) THEN
    RAISE EXCEPTION '0275-curriculum-import-discard requires the 0274-record-search-more-kinds ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0275-curriculum-import-discard'
  ) THEN
    RAISE EXCEPTION '0275-curriculum-import-discard is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0275-curriculum-import-discard.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0275-curriculum-import-discard',:'model_sha256',:'schema_sha256');

COMMIT;
