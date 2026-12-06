\echo 'Becomuna forward migration 0056-internal-communications'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0055-attendance-operations'
      AND model_sha256='0a763e2cb2ebaa394775e3762b33e5564911e19eb53e088b6d8f5509e7a4f452'
      AND schema_sha256='dd577eaaf3a3f376f495bbe56d9f4999082a67e9ce86b58301f13964f8715611'
  ) THEN
    RAISE EXCEPTION '0056-internal-communications requires the frozen 0055-attendance-operations ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0056-internal-communications'
  ) THEN
    RAISE EXCEPTION '0056-internal-communications is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0056-internal-communications.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0056-internal-communications',:'model_sha256',:'schema_sha256');

COMMIT;
