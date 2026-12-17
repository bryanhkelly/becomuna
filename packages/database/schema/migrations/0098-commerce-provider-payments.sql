\echo 'Becomuna forward migration 0098-commerce-provider-payments'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0096-institutional-administration'
      AND model_sha256='210c6f8ade4d72f99906f399d4f126e996273e9981b2c0827c277e0a39df7a10'
      AND schema_sha256='debb255e43150721d47a151d42a4fb68caf216d45120612b39dec2f95fb70836'
  ) THEN
    RAISE EXCEPTION '0098-commerce-provider-payments requires the frozen 0096-institutional-administration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0098-commerce-provider-payments'
  ) THEN
    RAISE EXCEPTION '0098-commerce-provider-payments is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0098-commerce-provider-payments.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0098-commerce-provider-payments',:'model_sha256',:'schema_sha256');

COMMIT;
