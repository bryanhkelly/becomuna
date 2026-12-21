\echo 'Becomuna forward migration 0161-program-record-measures'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0160-program-configuration'
      AND model_sha256='0a288351392a30bc5b3adda3190fe7fe2d04ef9fdbb0adddfca1cb02f946d994'
      AND schema_sha256='56f56a768794bb972474d6b9bb620367e3d1d1e938101c97ecf2cd12fbc814e6'
  ) THEN
    RAISE EXCEPTION '0161-program-record-measures requires the 0160-program-configuration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0161-program-record-measures'
  ) THEN
    RAISE EXCEPTION '0161-program-record-measures is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0161-program-record-measures.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0161-program-record-measures',:'model_sha256',:'schema_sha256');

COMMIT;
