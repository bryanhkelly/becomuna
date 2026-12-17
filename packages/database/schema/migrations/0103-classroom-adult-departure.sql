\echo 'Becomuna forward migration 0103-classroom-adult-departure'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0102-personal-calendar-changes'
      AND model_sha256='e76052ad75704c23cfbef396a661d3e10aed46e9cb8c728b2ed91380817732b2'
      AND schema_sha256='2989296f11c7802826b2fa7e02154d78ae1ed4e143f62d9efcbece1ff4d98d7d'
  ) THEN
    RAISE EXCEPTION '0103-classroom-adult-departure requires the 0102-personal-calendar-changes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0103-classroom-adult-departure'
  ) THEN
    RAISE EXCEPTION '0103-classroom-adult-departure is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0103-classroom-adult-departure.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0103-classroom-adult-departure',:'model_sha256',:'schema_sha256');

COMMIT;