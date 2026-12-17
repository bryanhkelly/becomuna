\echo 'Becomuna forward migration 0109-calendar-lookups'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0108-website-template-install-renderer-identity'
      AND model_sha256='7c107c902d7a45c530fa42422b4cc9784677365e0ea406eccafb799a3d64d60a'
      AND schema_sha256='96b341de2b63b85504692e6952a445fa64ca029949609d78ac74b7a296ddf74c'
  ) THEN
    RAISE EXCEPTION '0109-calendar-lookups requires the frozen 0108-website-template-install-renderer-identity ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0109-calendar-lookups'
  ) THEN
    RAISE EXCEPTION '0109-calendar-lookups is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0109-calendar-lookups.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0109-calendar-lookups',:'model_sha256',:'schema_sha256');

COMMIT;
