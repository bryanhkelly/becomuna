\echo 'Becomuna forward migration 0022-versioned-site-media'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0021-curriculum-file-delivery'
      AND model_sha256='d1a9024f0f43915bccc9e4cf79b9b1690cda0c279fcbd17effe529d98d84e1d7'
      AND schema_sha256='6a08e8a161cb7be5356a8efaf3e8be5a9f950429d25c45092185c380fed43245'
  ) THEN
    RAISE EXCEPTION '0022-versioned-site-media requires the frozen 0021-curriculum-file-delivery ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0022-versioned-site-media'
  ) THEN
    RAISE EXCEPTION '0022-versioned-site-media is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0022-versioned-site-media.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0022-versioned-site-media',:'model_sha256',:'schema_sha256');

COMMIT;
