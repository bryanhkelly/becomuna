\echo 'Becomuna forward migration 0080-admission-application-review'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0079-enrollment-lifecycle-readback'
      AND model_sha256='be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a'
      AND schema_sha256='457a53dface1eeb3759e7de0ff8afd6d6c36fd68ada34f692d45c51be32b76d2'
  ) THEN
    RAISE EXCEPTION '0080-admission-application-review requires the frozen 0079-enrollment-lifecycle-readback ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0080-admission-application-review'
  ) THEN
    RAISE EXCEPTION '0080-admission-application-review is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0080-admission-application-review.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0080-admission-application-review',:'model_sha256',:'schema_sha256');

COMMIT;