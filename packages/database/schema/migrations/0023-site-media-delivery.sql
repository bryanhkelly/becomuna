\echo 'Becomuna forward migration 0023-site-media-delivery'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0022-versioned-site-media'
      AND model_sha256='d1a9024f0f43915bccc9e4cf79b9b1690cda0c279fcbd17effe529d98d84e1d7'
      AND schema_sha256='1c92c7ccfec70c4938950aff81f07e5bc8dc16b5e4dd74d143c9c1a2409f13fa'
  ) THEN
    RAISE EXCEPTION '0023-site-media-delivery requires the frozen 0022-versioned-site-media ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0023-site-media-delivery'
  ) THEN
    RAISE EXCEPTION '0023-site-media-delivery is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0023-site-media-delivery.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0023-site-media-delivery',:'model_sha256',:'schema_sha256');

COMMIT;
