\echo 'Becomuna forward migration 0284-curriculum-plan-revisions'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0283-lesson-links-and-plans'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='d241515a566dac2b9dcf11c44811585ac21bd0d0c1e79ce7a585d35cc27e60bd'
  ) THEN
    RAISE EXCEPTION '0284-curriculum-plan-revisions requires the 0283-lesson-links-and-plans ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0284-curriculum-plan-revisions'
  ) THEN
    RAISE EXCEPTION '0284-curriculum-plan-revisions is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0284-curriculum-plan-revisions.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0284-curriculum-plan-revisions',:'model_sha256',:'schema_sha256');

COMMIT;
