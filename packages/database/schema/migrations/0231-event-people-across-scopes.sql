\echo 'Becomuna forward migration 0231-event-people-across-scopes'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0230-safety-roles-and-reporting'
      AND model_sha256='4fec33d303ccdb76475481edca6b7799fb2830673842381c8147bbefe32c152a'
      AND schema_sha256='b480fa6eb75efc1aa9bc3f5da2234a216c4746f6c90186a4bb5d8fd8d38ee614'
  ) THEN
    RAISE EXCEPTION '0231-event-people-across-scopes requires the 0230-safety-roles-and-reporting ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0231-event-people-across-scopes'
  ) THEN
    RAISE EXCEPTION '0231-event-people-across-scopes is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0231-event-people-across-scopes.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0231-event-people-across-scopes',:'model_sha256',:'schema_sha256');

COMMIT;
