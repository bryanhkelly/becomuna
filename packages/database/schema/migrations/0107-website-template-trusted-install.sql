\echo 'Becomuna forward migration 0107-website-template-trusted-install'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0106-notification-feed'
      AND model_sha256='7c107c902d7a45c530fa42422b4cc9784677365e0ea406eccafb799a3d64d60a'
      AND schema_sha256='d2be94959558aa7599924622fd6b1967eeac528f11156cb50909fbf6e9800061'
  ) THEN
    RAISE EXCEPTION '0107-website-template-trusted-install requires the 0106-notification-feed ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0107-website-template-trusted-install'
  ) THEN
    RAISE EXCEPTION '0107-website-template-trusted-install is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0107-website-template-trusted-install.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0107-website-template-trusted-install',:'model_sha256',:'schema_sha256');

COMMIT;