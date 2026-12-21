\echo 'Becomuna forward migration 0162-program-configuration-cleanup'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0161-program-record-measures'
      AND model_sha256='0a288351392a30bc5b3adda3190fe7fe2d04ef9fdbb0adddfca1cb02f946d994'
      AND schema_sha256='05706e5d8fef6893e4260ab03cf1cfd4f44109a8bb0f451cca5205e207df1c9f'
  ) THEN
    RAISE EXCEPTION '0162-program-configuration-cleanup requires the 0161-program-record-measures ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0162-program-configuration-cleanup'
  ) THEN
    RAISE EXCEPTION '0162-program-configuration-cleanup is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0162-program-configuration-cleanup.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0162-program-configuration-cleanup',:'model_sha256',:'schema_sha256');

COMMIT;
