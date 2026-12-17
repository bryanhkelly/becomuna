\echo 'Becomuna forward migration 0101-account-session-administration'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0100-commerce-provider-payments'
      AND model_sha256='210c6f8ade4d72f99906f399d4f126e996273e9981b2c0827c277e0a39df7a10'
      AND schema_sha256='4ffacfeca8c002a7e47166fb1b38f46ad8dd785ac5bf4a5c1af9bb3f1618e8b2'
  ) THEN
    RAISE EXCEPTION '0101-account-session-administration requires the 0100-commerce-provider-payments ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0101-account-session-administration'
  ) THEN
    RAISE EXCEPTION '0101-account-session-administration is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0101-account-session-administration.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0101-account-session-administration',:'model_sha256',:'schema_sha256');

COMMIT;
