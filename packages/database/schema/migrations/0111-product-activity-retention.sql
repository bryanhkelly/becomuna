\echo 'Becomuna forward migration 0111-product-activity-retention'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0110-notification-actions'
      AND model_sha256='7c107c902d7a45c530fa42422b4cc9784677365e0ea406eccafb799a3d64d60a'
      AND schema_sha256='66725b3fb55b10a199a89d14a9daca300e514d3d3915f1a1895ff99f2c697f88'
  ) THEN
    RAISE EXCEPTION '0111-product-activity-retention requires the 0110-notification-actions ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0111-product-activity-retention'
  ) THEN
    RAISE EXCEPTION '0111-product-activity-retention is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0111-product-activity-retention.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0111-product-activity-retention',:'model_sha256',:'schema_sha256');

COMMIT;