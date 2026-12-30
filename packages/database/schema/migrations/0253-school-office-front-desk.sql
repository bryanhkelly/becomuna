\echo 'Becomuna forward migration 0253-school-office-front-desk'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0252-parent-email-and-full-name-search'
      AND model_sha256='87a430c76fd5c28d148096b5ce9fa6452571fd4777ed34af60f1728ade31a540'
      AND schema_sha256='90e1f2938e8529d5daeda726549f4eecbfa81d555647c3ec5b78d01face95a37'
  ) THEN
    RAISE EXCEPTION '0253-school-office-front-desk requires the 0252-parent-email-and-full-name-search ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0253-school-office-front-desk'
  ) THEN
    RAISE EXCEPTION '0253-school-office-front-desk is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0253-school-office-front-desk.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0253-school-office-front-desk',:'model_sha256',:'schema_sha256');

COMMIT;
