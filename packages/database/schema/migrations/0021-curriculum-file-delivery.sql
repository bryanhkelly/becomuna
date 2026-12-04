\echo 'Becomuna forward migration 0021-curriculum-file-delivery'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0020-file-platform'
      AND model_sha256='d1a9024f0f43915bccc9e4cf79b9b1690cda0c279fcbd17effe529d98d84e1d7'
      AND schema_sha256='8f0b20ac12ef35b497a0bf1833db7367dcd3fc483560c8031c0b59867fcc76b4'
  ) THEN
    RAISE EXCEPTION '0021-curriculum-file-delivery requires the frozen 0020-file-platform ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0021-curriculum-file-delivery'
  ) THEN
    RAISE EXCEPTION '0021-curriculum-file-delivery is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0021-curriculum-file-delivery.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0021-curriculum-file-delivery',:'model_sha256',:'schema_sha256');

COMMIT;
