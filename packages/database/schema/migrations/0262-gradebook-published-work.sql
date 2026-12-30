\echo 'Becomuna forward migration 0262-gradebook-published-work'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0261-credential-verification'
      AND model_sha256='40897d0060a7d1c74edb08911d8b96eb393f29db2251bf149b047f65e407d98e'
      AND schema_sha256='c31e0a78fa400d89df69c820a8e8516a2c8dd9b11461aae5f56eeedf519b1731'
  ) THEN
    RAISE EXCEPTION '0262-gradebook-published-work requires the 0261-credential-verification ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0262-gradebook-published-work'
  ) THEN
    RAISE EXCEPTION '0262-gradebook-published-work is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0262-gradebook-published-work.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0262-gradebook-published-work',:'model_sha256',:'schema_sha256');

COMMIT;
