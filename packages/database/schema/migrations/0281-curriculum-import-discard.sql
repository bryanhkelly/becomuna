\echo 'Becomuna forward migration 0281-curriculum-import-discard'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0280-administrators-highest-access'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='bb25cfbddb9869a50f35833c4c3b7d377c1fd045a489e88bdfb6f7997800a758'
  ) THEN
    RAISE EXCEPTION '0281-curriculum-import-discard requires the 0280-administrators-highest-access ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0281-curriculum-import-discard'
  ) THEN
    RAISE EXCEPTION '0281-curriculum-import-discard is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0281-curriculum-import-discard.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0281-curriculum-import-discard',:'model_sha256',:'schema_sha256');

COMMIT;
