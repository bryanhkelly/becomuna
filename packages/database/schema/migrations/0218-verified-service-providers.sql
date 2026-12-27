\echo 'Becomuna forward migration 0218-verified-service-providers'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0217-child-conversations'
      AND model_sha256='494fba5bcb7a26dbf2222854257c9ac9c1ae51d94bd2d2bdda9b1af1955cc46d'
      AND schema_sha256='63589f9209d3db81b1e4336c8c4927c9b662333f17ac7522359aa38c41a55b65'
  ) THEN
    RAISE EXCEPTION '0218-verified-service-providers requires the 0217-child-conversations ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0218-verified-service-providers'
  ) THEN
    RAISE EXCEPTION '0218-verified-service-providers is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0218-verified-service-providers.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0218-verified-service-providers',:'model_sha256',:'schema_sha256');

COMMIT;
