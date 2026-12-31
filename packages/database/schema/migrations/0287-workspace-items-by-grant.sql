\echo 'Becomuna forward migration 0287-workspace-items-by-grant'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0286-read-lookup-indexes'
      AND model_sha256='89cb14f23449e7561eff2e7c2def796ccd583189a056fccfc86216cb6c6c328d'
      AND schema_sha256='764dd68b3d14b510cb48300abcaf64c701c3c48654225db4a12cc755bcef4e01'
  ) THEN
    RAISE EXCEPTION '0287-workspace-items-by-grant requires the 0286-read-lookup-indexes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0287-workspace-items-by-grant'
  ) THEN
    RAISE EXCEPTION '0287-workspace-items-by-grant is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0287-workspace-items-by-grant.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0287-workspace-items-by-grant',:'model_sha256',:'schema_sha256');

COMMIT;
