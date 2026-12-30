\echo 'Becomuna forward migration 0254-school-office-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0253-school-office-front-desk'
      AND model_sha256='0d400ba32a1ef22d500cbb5d01aa618940335ed96463bca73e82c6432019a207'
      AND schema_sha256='96d8b6cc7643d0b0a1e7273fbc1c941c85dc191eac8adfcea58191c673cec792'
  ) THEN
    RAISE EXCEPTION '0254-school-office-records requires the 0253-school-office-front-desk ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0254-school-office-records'
  ) THEN
    RAISE EXCEPTION '0254-school-office-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0254-school-office-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0254-school-office-records',:'model_sha256',:'schema_sha256');

COMMIT;
