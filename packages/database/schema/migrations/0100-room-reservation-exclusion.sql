\echo 'Becomuna forward migration 0100-room-reservation-exclusion'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0099-account-session-administration'
      AND model_sha256='210c6f8ade4d72f99906f399d4f126e996273e9981b2c0827c277e0a39df7a10'
      AND schema_sha256='b4d856e189311d5281811c228cb191b8179610790d9ae44b165806cee0986f0d'
  ) THEN
    RAISE EXCEPTION '0100-room-reservation-exclusion requires the frozen 0099-account-session-administration ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0100-room-reservation-exclusion'
  ) THEN
    RAISE EXCEPTION '0100-room-reservation-exclusion is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0100-room-reservation-exclusion.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0100-room-reservation-exclusion',:'model_sha256',:'schema_sha256');

COMMIT;
