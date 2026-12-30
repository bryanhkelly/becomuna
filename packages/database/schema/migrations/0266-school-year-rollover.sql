\echo 'Becomuna forward migration 0266-school-year-rollover'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0265-school-office-records'
      AND model_sha256='bf97737e2ad187fbdffdb99b629e5c9e27c606e7299c6baa8b7116c1b45fa133'
      AND schema_sha256='0c0ba4f74f611bc790968b5037b80e4784aac9e605085ecbbed515c61ff9cc4d'
  ) THEN
    RAISE EXCEPTION '0266-school-year-rollover requires the 0265-school-office-records ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0266-school-year-rollover'
  ) THEN
    RAISE EXCEPTION '0266-school-year-rollover is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0266-school-year-rollover.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0266-school-year-rollover',:'model_sha256',:'schema_sha256');

COMMIT;
