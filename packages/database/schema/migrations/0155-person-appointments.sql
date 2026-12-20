\echo 'Becomuna forward migration 0155-person-appointments'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0154-my-sites'
      AND model_sha256='39e0c59840e13e441ecc14d8ec0cc1e65033bf595404a9625b57797e5e4b23e2'
      AND schema_sha256='8776645d8251ab382d4690f5461c0bc8e6e79be3f069ecb3b9767fdd0b3484d5'
  ) THEN
    RAISE EXCEPTION '0155-person-appointments requires the 0154-my-sites ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0155-person-appointments'
  ) THEN
    RAISE EXCEPTION '0155-person-appointments is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0155-person-appointments.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0155-person-appointments',:'model_sha256',:'schema_sha256');

COMMIT;
