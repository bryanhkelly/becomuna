\echo 'Becomuna forward migration 0078-admission-application-lifecycle'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0077-admission-offer-integrity'
      AND model_sha256='be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a'
      AND schema_sha256='e910021d977961489117c071a77dd64489978ad7fcd508dec3249bae562e36a5'
  ) THEN
    RAISE EXCEPTION '0078-admission-application-lifecycle requires the frozen 0077-admission-offer-integrity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0078-admission-application-lifecycle'
  ) THEN
    RAISE EXCEPTION '0078-admission-application-lifecycle is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0078-admission-application-lifecycle.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0078-admission-application-lifecycle',:'model_sha256',:'schema_sha256');

COMMIT;
