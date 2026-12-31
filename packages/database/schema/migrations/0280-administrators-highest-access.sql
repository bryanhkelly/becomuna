\echo 'Becomuna forward migration 0280-administrators-highest-access'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0279-saved-views-and-favorites'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='db1be1dea18c020fe83d484ebff2daaa0f04384564874e80082e475e6e6c056c'
  ) THEN
    RAISE EXCEPTION '0280-administrators-highest-access requires the 0279-saved-views-and-favorites ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0280-administrators-highest-access'
  ) THEN
    RAISE EXCEPTION '0280-administrators-highest-access is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0280-administrators-highest-access.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0280-administrators-highest-access',:'model_sha256',:'schema_sha256');

COMMIT;
