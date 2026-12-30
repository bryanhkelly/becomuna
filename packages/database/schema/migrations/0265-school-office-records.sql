\echo 'Becomuna forward migration 0265-school-office-records'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0264-admission-questions-and-references'
      AND model_sha256='89ae8571744e003a3973c2249e9ff8cc5ce9b585d0b027da830fd0452b3f2ab5'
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
