\echo 'Becomuna forward migration 0149-people-circles'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0148-launch-studio-site-setup'
      AND model_sha256='f335d0b543a1686cf74202b3c49a9a62b8736e35287f4c5ab141a19ad1097163'
      AND schema_sha256='de24baa804b5a69c306933188bb5589882d4ba1100d3be3d44c4a04d18476bed'
  ) THEN
    RAISE EXCEPTION '0149-people-circles requires the 0148-launch-studio-site-setup ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0149-people-circles'
  ) THEN
    RAISE EXCEPTION '0149-people-circles is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0149-people-circles.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0149-people-circles',:'model_sha256',:'schema_sha256');

COMMIT;
