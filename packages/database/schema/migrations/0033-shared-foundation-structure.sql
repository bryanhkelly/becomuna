\echo 'Becomuna forward migration 0033-shared-foundation-structure'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0032-external-resources-meetings'
      AND model_sha256='1f6ad957c336b703f221f4be9f4beb2e10ddf93ed1ffcd846f6949fe45db7a04'
      AND schema_sha256='fd80a6a92285c23d0436a2a474266f44d6a0658f816b81b279e59bc1ad2ee149'
  ) THEN
    RAISE EXCEPTION '0033-shared-foundation-structure requires the frozen 0032-external-resources-meetings ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0033-shared-foundation-structure'
  ) THEN
    RAISE EXCEPTION '0033-shared-foundation-structure is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0033-shared-foundation-structure.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0033-shared-foundation-structure',:'model_sha256',:'schema_sha256');

COMMIT;
