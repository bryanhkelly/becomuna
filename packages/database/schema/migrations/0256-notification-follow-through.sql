\echo 'Becomuna forward migration 0256-notification-follow-through'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0255-website-design-catalog-1-25'
      AND model_sha256='52c0baee357aee3efbd1b75e1a1559434a100736ca224fd73765de12fae7a505'
      AND schema_sha256='a08fbf5d48abb9014af3c08fad8fc826ba4af3f3b5e9aaedaddbf2c77461516e'
  ) THEN
    RAISE EXCEPTION '0256-notification-follow-through requires the 0255-website-design-catalog-1-25 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0256-notification-follow-through'
  ) THEN
    RAISE EXCEPTION '0256-notification-follow-through is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0256-notification-follow-through.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0256-notification-follow-through',:'model_sha256',:'schema_sha256');

COMMIT;
