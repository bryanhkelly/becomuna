\echo 'Becomuna forward migration 0232-organization-structure'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0231-event-people-across-scopes'
      AND model_sha256='4fec33d303ccdb76475481edca6b7799fb2830673842381c8147bbefe32c152a'
      AND schema_sha256='69c7043e4fd2f7fe7018620cb077b3e072d0e7e56eb09e6ab07f5abd3470edd8'
  ) THEN
    RAISE EXCEPTION '0232-organization-structure requires the 0231-event-people-across-scopes ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0232-organization-structure'
  ) THEN
    RAISE EXCEPTION '0232-organization-structure is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0232-organization-structure.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0232-organization-structure',:'model_sha256',:'schema_sha256');

COMMIT;
