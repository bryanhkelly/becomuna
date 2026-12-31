\echo 'Becomuna forward migration 0316-next-things'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0315-documents-and-course-versions'
      AND model_sha256='dc9719cdc5059ec4eeeb7e4fd96e29d505b6308ecdea27006584fc0234defa94'
      AND schema_sha256='8138a759f4ae5bac9a77f82704b222d24ffc869ab399e8ce8b7da542ef27674f'
  ) THEN
    RAISE EXCEPTION '0316-next-things requires the 0315-documents-and-course-versions ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0316-next-things'
  ) THEN
    RAISE EXCEPTION '0316-next-things is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0316-next-things.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0316-next-things',:'model_sha256',:'schema_sha256');

COMMIT;
