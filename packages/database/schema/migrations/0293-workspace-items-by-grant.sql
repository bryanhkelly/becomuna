\echo 'Becomuna forward migration 0293-workspace-items-by-grant'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0292-announcements-templates-follow-up'
      AND model_sha256='d79c1ffaa3371be77e7585a6d1df4e8d160a37de050d6116ad7d386fe5afe49a'
      AND schema_sha256='31b871ecab0a761358740f1151be17b7920565799fb14072af1a450c9c90b28d'
  ) THEN
    RAISE EXCEPTION '0293-workspace-items-by-grant requires the 0292-announcements-templates-follow-up ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0293-workspace-items-by-grant'
  ) THEN
    RAISE EXCEPTION '0293-workspace-items-by-grant is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0293-workspace-items-by-grant.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0293-workspace-items-by-grant',:'model_sha256',:'schema_sha256');

COMMIT;
