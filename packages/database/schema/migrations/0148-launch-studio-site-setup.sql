\echo 'Becomuna forward migration 0148-launch-studio-site-setup'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0147-launch-studio-conversations'
      AND model_sha256='79269d5182b748fda5b77f7ef4e3a57c9a19eea657c3c1fc2512628f306457cb'
      AND schema_sha256='cd6ce9b697c406ad1aa616b5ee39c8e560636fba3d11c144a9e3ab01a91ec59c'
  ) THEN
    RAISE EXCEPTION '0148-launch-studio-site-setup requires the 0147-launch-studio-conversations ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0148-launch-studio-site-setup'
  ) THEN
    RAISE EXCEPTION '0148-launch-studio-site-setup is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0148-launch-studio-site-setup.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0148-launch-studio-site-setup',:'model_sha256',:'schema_sha256');

COMMIT;
