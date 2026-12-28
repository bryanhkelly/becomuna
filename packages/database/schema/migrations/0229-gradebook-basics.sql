\echo 'Becomuna forward migration 0229-gradebook-basics'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0228-program-joining-and-my-sites'
      AND model_sha256='58c3672e82ea0c8b13e4021fff7adeaac2d2be7f9910096b9629270aa6e80a51'
      AND schema_sha256='2e955bcc1c25c74f1aec9c9c218d8634b15923e4a3ecb3e656f21b7109e51c72'
  ) THEN
    RAISE EXCEPTION '0229-gradebook-basics requires the 0228-program-joining-and-my-sites ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0229-gradebook-basics'
  ) THEN
    RAISE EXCEPTION '0229-gradebook-basics is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0229-gradebook-basics.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0229-gradebook-basics',:'model_sha256',:'schema_sha256');

COMMIT;
