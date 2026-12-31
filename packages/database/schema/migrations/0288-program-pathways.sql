\echo 'Becomuna forward migration 0288-program-pathways'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0287-read-lookup-indexes'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='0c759b42dff41acc874d6c6b85a2133582443cf00a7ab36069286efb8848853f'
  ) THEN
    RAISE EXCEPTION '0288-program-pathways requires the 0287-read-lookup-indexes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0288-program-pathways'
  ) THEN
    RAISE EXCEPTION '0288-program-pathways is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0288-program-pathways.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0288-program-pathways',:'model_sha256',:'schema_sha256');

COMMIT;
