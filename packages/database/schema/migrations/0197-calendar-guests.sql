\echo 'Becomuna forward migration 0197-calendar-guests'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0196-website-design-catalog-1-22'
      AND model_sha256='54bf8aa5fc438d956db894d280e1c045d13b3caeed07349b4d87d2f74d7bd6c5'
      AND schema_sha256='6d6ad2f54b562d30671e36b5cb7f6c2eebe2c18c76c300bb1691e1652183d97c'
  ) THEN
    RAISE EXCEPTION '0197-calendar-guests requires the 0196-website-design-catalog-1-22 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0197-calendar-guests'
  ) THEN
    RAISE EXCEPTION '0197-calendar-guests is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0197-calendar-guests.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0197-calendar-guests',:'model_sha256',:'schema_sha256');

COMMIT;
