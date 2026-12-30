\echo 'Becomuna forward migration 0252-parent-email-and-full-name-search'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0251-notifications-name-the-learner'
      AND model_sha256='87a430c76fd5c28d148096b5ce9fa6452571fd4777ed34af60f1728ade31a540'
      AND schema_sha256='53ddff3330406edf4c9e2ae0e499afc137cc020441578917847621fe99ef2de2'
  ) THEN
    RAISE EXCEPTION '0252-parent-email-and-full-name-search requires the 0251-notifications-name-the-learner ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0252-parent-email-and-full-name-search'
  ) THEN
    RAISE EXCEPTION '0252-parent-email-and-full-name-search is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0252-parent-email-and-full-name-search.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0252-parent-email-and-full-name-search',:'model_sha256',:'schema_sha256');

COMMIT;
