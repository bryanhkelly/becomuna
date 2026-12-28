\echo 'Becomuna forward migration 0234-program-sites-and-requests'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0233-conference-organizer-class-time'
      AND model_sha256='eb7da9d79efcbaeb15b7297a68546d84e5ae3f86b3a42848de34c3348e782993'
      AND schema_sha256='cc616941311d11d53d1ec90e9234a4c1cd1d2acf4c34ac8456527070e53e9bb5'
  ) THEN
    RAISE EXCEPTION '0234-program-sites-and-requests requires the 0233-conference-organizer-class-time ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0234-program-sites-and-requests'
  ) THEN
    RAISE EXCEPTION '0234-program-sites-and-requests is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0234-program-sites-and-requests.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0234-program-sites-and-requests',:'model_sha256',:'schema_sha256');

COMMIT;
