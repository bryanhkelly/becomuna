\echo 'Becomuna forward migration 0077-admission-offer-integrity'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0076-website-template-release-install'
      AND model_sha256='be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a'
      AND schema_sha256='9e35cacc62bb7f8af632ba496391b414b12cbdc69f1964384ec4eb2112399ea9'
  ) THEN
    RAISE EXCEPTION '0077-admission-offer-integrity requires the frozen 0076-website-template-release-install ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0077-admission-offer-integrity'
  ) THEN
    RAISE EXCEPTION '0077-admission-offer-integrity is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0077-admission-offer-integrity.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0077-admission-offer-integrity',:'model_sha256',:'schema_sha256');

COMMIT;
