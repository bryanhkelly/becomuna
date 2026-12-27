\echo 'Becomuna forward migration 0198-site-address-rename'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0197-calendar-guests'
      AND model_sha256='8dd11ba0f6bb859f6eb7f63066ab9aa9c6850738abee116e8ea3f4967de9d787'
      AND schema_sha256='ee89fcaf764cffef7803913d92a91d91ff3f67cae0eef33275e3894b7f5edc7e'
  ) THEN
    RAISE EXCEPTION '0198-site-address-rename requires the 0197-calendar-guests ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0198-site-address-rename'
  ) THEN
    RAISE EXCEPTION '0198-site-address-rename is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0198-site-address-rename.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0198-site-address-rename',:'model_sha256',:'schema_sha256');

COMMIT;
