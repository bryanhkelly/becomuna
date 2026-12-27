\echo 'Becomuna forward migration 0219-family-materials'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0218-verified-service-providers'
      AND model_sha256='494fba5bcb7a26dbf2222854257c9ac9c1ae51d94bd2d2bdda9b1af1955cc46d'
      AND schema_sha256='6e1f29ed2d0153391090d6e133d74a909fd82bd42f1342e36050c872d829b20f'
  ) THEN
    RAISE EXCEPTION '0219-family-materials requires the 0218-verified-service-providers ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0219-family-materials'
  ) THEN
    RAISE EXCEPTION '0219-family-materials is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0219-family-materials.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0219-family-materials',:'model_sha256',:'schema_sha256');

COMMIT;
