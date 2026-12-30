\echo 'Becomuna forward migration 0259-school-office-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0258-school-office-front-desk'
      AND model_sha256='6afcfbf35169e9e326dc7e4f59c7dc208388b3ae3127c0276ba367623448d89f'
      AND schema_sha256='96d8b6cc7643d0b0a1e7273fbc1c941c85dc191eac8adfcea58191c673cec792'
  ) THEN
    RAISE EXCEPTION '0259-school-office-records requires the 0258-school-office-front-desk ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0259-school-office-records'
  ) THEN
    RAISE EXCEPTION '0259-school-office-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0259-school-office-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0259-school-office-records',:'model_sha256',:'schema_sha256');

COMMIT;
