\echo 'Becomuna forward migration 0272-join-and-share-reads'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0271-reopened-work-is-not-outstanding'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='cb983498a737efa41baa9903c4f415296f4bb29ed5664c25ae39fd20d12d44a3'
  ) THEN
    RAISE EXCEPTION '0272-join-and-share-reads requires the 0271-reopened-work-is-not-outstanding ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0272-join-and-share-reads'
  ) THEN
    RAISE EXCEPTION '0272-join-and-share-reads is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0272-join-and-share-reads.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0272-join-and-share-reads',:'model_sha256',:'schema_sha256');

COMMIT;
