\echo 'Becomuna forward migration 0079-enrollment-lifecycle-readback'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0078-admission-application-lifecycle'
      AND model_sha256='be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a'
      AND schema_sha256='f0e8cad6a2f4629aa0351e3948f8a3425092b15b3f0300edc0b81de2c623e4a8'
  ) THEN
    RAISE EXCEPTION '0079-enrollment-lifecycle-readback requires the frozen 0078-admission-application-lifecycle ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0079-enrollment-lifecycle-readback'
  ) THEN
    RAISE EXCEPTION '0079-enrollment-lifecycle-readback is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0079-enrollment-lifecycle-readback.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0079-enrollment-lifecycle-readback',:'model_sha256',:'schema_sha256');

COMMIT;