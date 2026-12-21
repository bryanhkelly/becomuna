\echo 'Becomuna forward migration 0163-website-renderer-1-17'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0162-program-configuration-cleanup'
      AND model_sha256='d27db3a2ae01be941ef94d558059febaf68902ad6006d4450856c3f1a0e99de9'
      AND schema_sha256='9fcae05c6018a062b91c6de08ba23ad20b6c0604b50740e8d39663ae9f800db8'
  ) THEN
    RAISE EXCEPTION '0163-website-renderer-1-17 requires the 0162-program-configuration-cleanup ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0163-website-renderer-1-17'
  ) THEN
    RAISE EXCEPTION '0163-website-renderer-1-17 is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0163-website-renderer-1-17.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0163-website-renderer-1-17',:'model_sha256',:'schema_sha256');

COMMIT;
