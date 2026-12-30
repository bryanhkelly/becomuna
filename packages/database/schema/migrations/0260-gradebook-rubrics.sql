\echo 'Becomuna forward migration 0260-gradebook-rubrics'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0259-gradebook-categories'
      AND model_sha256='40edce744ed5dece106335db96551250943830b252e9c5930996045276539823'
      AND schema_sha256='e68eeba6f84ff7f67ce1550b24090080f7aa6ef7939cb65e7f454ece3ba30fc1'
  ) THEN
    RAISE EXCEPTION '0260-gradebook-rubrics requires the 0259-gradebook-categories ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0260-gradebook-rubrics'
  ) THEN
    RAISE EXCEPTION '0260-gradebook-rubrics is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0260-gradebook-rubrics.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0260-gradebook-rubrics',:'model_sha256',:'schema_sha256');

COMMIT;
