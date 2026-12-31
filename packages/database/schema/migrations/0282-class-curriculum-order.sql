\echo 'Becomuna forward migration 0282-class-curriculum-order'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0281-curriculum-import-discard'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='304531d11b335bdfcd4254ab508e6d1c2557e025fb02189a615c9f076fd75c8a'
  ) THEN
    RAISE EXCEPTION '0282-class-curriculum-order requires the 0281-curriculum-import-discard ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0282-class-curriculum-order'
  ) THEN
    RAISE EXCEPTION '0282-class-curriculum-order is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0282-class-curriculum-order.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0282-class-curriculum-order',:'model_sha256',:'schema_sha256');

COMMIT;
