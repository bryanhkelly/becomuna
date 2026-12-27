\echo 'Becomuna forward migration 0205-marketplace-for-sites'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0205-marketplace-for-sites'
      AND model_sha256='88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81'
      AND schema_sha256='a895fa6e2101014dd16f3f292461e0e4dbe1b3d5f12d2b99d0a09c2482c8d576'
  ) THEN
    RAISE EXCEPTION '0205-marketplace-for-sites requires the 0205-marketplace-for-sites ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0205-marketplace-for-sites'
  ) THEN
    RAISE EXCEPTION '0205-marketplace-for-sites is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0205-marketplace-for-sites.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0205-marketplace-for-sites',:'model_sha256',:'schema_sha256');

COMMIT;
