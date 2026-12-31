\echo 'Becomuna forward migration 0304-class-dates'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0303-prospect-follow-up'
      AND model_sha256='2dfcc59400ac71bed65d1630f5944c99ebd70109c16cf2092214dd8751eb772d'
      AND schema_sha256='9d4b98e7264a3a959660e78bcbfdacfe3d6858974c3c12c0458a797e697c530f'
  ) THEN
    RAISE EXCEPTION '0304-class-dates requires the 0303-prospect-follow-up ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0304-class-dates'
  ) THEN
    RAISE EXCEPTION '0304-class-dates is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0304-class-dates.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0304-class-dates',:'model_sha256',:'schema_sha256');

COMMIT;
