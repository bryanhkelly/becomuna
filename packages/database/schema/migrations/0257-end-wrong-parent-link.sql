\echo 'Becomuna forward migration 0257-end-wrong-parent-link'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0256-notification-follow-through'
      AND model_sha256='41b4e6f96a447979029ede6310bc5cf9edd33adfc32b2e95744c57842a79f052'
      AND schema_sha256='a65aa177d7008d7e383f5ec6489982312b05d21c69d5174b87b543d6897d5bcf'
  ) THEN
    RAISE EXCEPTION '0257-end-wrong-parent-link requires the 0256-notification-follow-through ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0257-end-wrong-parent-link'
  ) THEN
    RAISE EXCEPTION '0257-end-wrong-parent-link is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0257-end-wrong-parent-link.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0257-end-wrong-parent-link',:'model_sha256',:'schema_sha256');

COMMIT;
