\echo 'Becomuna forward migration 0034-shared-foundation-structure'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0033-protected-resource-access'
      AND model_sha256='75f3895c54e17b73d4185f65d0ac1c938f42dbcbddadedeaf1acdc7f0d4684b0'
      AND schema_sha256='6c843763a33e52fcda56778aed71ca90005670ed2520a92485117c1b489e6074'
  ) THEN
    RAISE EXCEPTION '0034-shared-foundation-structure requires the frozen 0033-protected-resource-access ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0034-shared-foundation-structure'
  ) THEN
    RAISE EXCEPTION '0034-shared-foundation-structure is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0034-shared-foundation-structure.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0034-shared-foundation-structure',:'model_sha256',:'schema_sha256');

COMMIT;
