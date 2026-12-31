\echo 'Becomuna forward migration 0283-lesson-links-and-plans'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0282-class-curriculum-order'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='a0baab1bba72e1d156a690fe4465b830f73889127670cbdc812afdcdcc14410f'
  ) THEN
    RAISE EXCEPTION '0283-lesson-links-and-plans requires the 0282-class-curriculum-order ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0283-lesson-links-and-plans'
  ) THEN
    RAISE EXCEPTION '0283-lesson-links-and-plans is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0283-lesson-links-and-plans.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0283-lesson-links-and-plans',:'model_sha256',:'schema_sha256');

COMMIT;
