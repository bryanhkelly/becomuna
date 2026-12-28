\echo 'Becomuna forward migration 0228-program-joining-and-my-sites'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0227-teaching-and-learning'
      AND model_sha256='58c3672e82ea0c8b13e4021fff7adeaac2d2be7f9910096b9629270aa6e80a51'
      AND schema_sha256='7c6674ebc4a2463b46fc0cd929495677dda184bca90587496e98292de29ccef1'
  ) THEN
    RAISE EXCEPTION '0228-program-joining-and-my-sites requires the 0227-teaching-and-learning ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0228-program-joining-and-my-sites'
  ) THEN
    RAISE EXCEPTION '0228-program-joining-and-my-sites is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0228-program-joining-and-my-sites.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0228-program-joining-and-my-sites',:'model_sha256',:'schema_sha256');

COMMIT;
