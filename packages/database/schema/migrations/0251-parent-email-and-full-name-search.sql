\echo 'Becomuna forward migration 0251-parent-email-and-full-name-search'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0250-child-and-teen-accounts'
      AND model_sha256='87a430c76fd5c28d148096b5ce9fa6452571fd4777ed34af60f1728ade31a540'
      AND schema_sha256='94e444f4b409ac5195b7eaca97df3f1c438a41db794e4e5a88b54cba676b8ae2'
  ) THEN
    RAISE EXCEPTION '0251-parent-email-and-full-name-search requires the 0250-child-and-teen-accounts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0251-parent-email-and-full-name-search'
  ) THEN
    RAISE EXCEPTION '0251-parent-email-and-full-name-search is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0251-parent-email-and-full-name-search.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0251-parent-email-and-full-name-search',:'model_sha256',:'schema_sha256');

COMMIT;
