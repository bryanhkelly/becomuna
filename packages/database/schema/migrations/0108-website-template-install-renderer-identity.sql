\echo 'Becomuna forward migration 0108-website-template-install-renderer-identity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0107-website-template-trusted-install'
      AND model_sha256='7c107c902d7a45c530fa42422b4cc9784677365e0ea406eccafb799a3d64d60a'
      AND schema_sha256='b745809701a9f3fb95683ac851251f0752092833d715cf0bb3ee4f94f64100a8'
  ) THEN
    RAISE EXCEPTION '0108-website-template-install-renderer-identity requires the 0107-website-template-trusted-install ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0108-website-template-install-renderer-identity'
  ) THEN
    RAISE EXCEPTION '0108-website-template-install-renderer-identity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0108-website-template-install-renderer-identity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0108-website-template-install-renderer-identity',:'model_sha256',:'schema_sha256');

COMMIT;