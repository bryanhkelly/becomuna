\echo 'Becomuna forward migration 0114-calendar-notifications'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0113-commerce-payment-reconciliation'
      AND model_sha256='f79e78e2ab7f1b67ef7024efca06bdc768ff30a1ecdaa8e09373865da865c765'
      AND schema_sha256='f951cc1dc01fe440b64788798f18bc3442fe72728f6c1dda2e7b12d576f0277e'
  ) THEN
    RAISE EXCEPTION '0114-calendar-notifications requires the frozen 0113-commerce-payment-reconciliation ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0114-calendar-notifications'
  ) THEN
    RAISE EXCEPTION '0114-calendar-notifications is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0114-calendar-notifications.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0114-calendar-notifications',:'model_sha256',:'schema_sha256');

COMMIT;
