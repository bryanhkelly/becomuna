\echo 'Becomuna forward migration 0145-retire-calendar-activity-identifiers'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0144-site-signup'
      AND model_sha256='75c29fc822c138c25faa1cf738edd5673992e72f10b5e65e953070a21fe14dc5'
      AND schema_sha256='7188506f2e37714c22873e6d4470761baa7c4c11e1bc3abf33c2c268c4ca9c2b'
  ) THEN
    RAISE EXCEPTION '0145-retire-calendar-activity-identifiers requires the 0144-site-signup ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0145-retire-calendar-activity-identifiers'
  ) THEN
    RAISE EXCEPTION '0145-retire-calendar-activity-identifiers is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0145-retire-calendar-activity-identifiers.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0145-retire-calendar-activity-identifiers',:'model_sha256',:'schema_sha256');

COMMIT;
