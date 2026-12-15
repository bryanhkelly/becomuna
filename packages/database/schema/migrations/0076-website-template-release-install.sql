\echo 'Becomuna forward migration 0076-website-template-release-install'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0075-indexed-learning-lookups'
      AND model_sha256='be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a'
      AND schema_sha256='5b3f5c4003e369df6304a5686127c93ee782f8684412b47f52f24fba034a1c47'
  ) THEN
    RAISE EXCEPTION '0076-website-template-release-install requires the frozen 0075-indexed-learning-lookups ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0076-website-template-release-install'
  ) THEN
    RAISE EXCEPTION '0076-website-template-release-install is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0076-website-template-release-install.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0076-website-template-release-install',:'model_sha256',:'schema_sha256');

COMMIT;