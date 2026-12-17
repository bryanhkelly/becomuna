\echo 'Becomuna forward migration 0110-calendar-notifications'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0109-calendar-lookups'
      AND model_sha256='7c107c902d7a45c530fa42422b4cc9784677365e0ea406eccafb799a3d64d60a'
      AND schema_sha256='7bec2efea47bc3fe8bb847c5e248e1e67e8e5499604b8641fecd50d47f5ac076'
  ) THEN
    RAISE EXCEPTION '0110-calendar-notifications requires the frozen 0109-calendar-lookups ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0110-calendar-notifications'
  ) THEN
    RAISE EXCEPTION '0110-calendar-notifications is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0110-calendar-notifications.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0110-calendar-notifications',:'model_sha256',:'schema_sha256');

COMMIT;
