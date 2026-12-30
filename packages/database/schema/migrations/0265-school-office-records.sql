\echo 'Becomuna forward migration 0265-school-office-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0264-admission-questions-and-references'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='1c56d246ac3e21094f89bdb927f4787952f5e70e5d9e51ff9850bf11e87d024d'
  ) THEN
    RAISE EXCEPTION '0265-school-office-records requires the 0264-admission-questions-and-references ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0265-school-office-records'
  ) THEN
    RAISE EXCEPTION '0265-school-office-records is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0265-school-office-records.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0265-school-office-records',:'model_sha256',:'schema_sha256');

COMMIT;
