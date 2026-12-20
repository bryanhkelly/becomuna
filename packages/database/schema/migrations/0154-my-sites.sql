\echo 'Becomuna forward migration 0154-my-sites'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0153-my-contacts'
      AND model_sha256='39e0c59840e13e441ecc14d8ec0cc1e65033bf595404a9625b57797e5e4b23e2'
      AND schema_sha256='584f37b4f87e1a2bffe9b45cc7e46b0a410a0d8f2a5098276270a01038b049eb'
  ) THEN
    RAISE EXCEPTION '0154-my-sites requires the 0153-my-contacts ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0154-my-sites'
  ) THEN
    RAISE EXCEPTION '0154-my-sites is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0154-my-sites.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0154-my-sites',:'model_sha256',:'schema_sha256');

COMMIT;
