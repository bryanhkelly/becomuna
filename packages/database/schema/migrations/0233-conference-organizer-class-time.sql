\echo 'Becomuna forward migration 0233-conference-organizer-class-time'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0232-organization-structure'
      AND model_sha256='eb7da9d79efcbaeb15b7297a68546d84e5ae3f86b3a42848de34c3348e782993'
      AND schema_sha256='d7d7f54da9ae78713f29d342321ae24a0653228645f98c69e983a7e10e41d503'
  ) THEN
    RAISE EXCEPTION '0233-conference-organizer-class-time requires the 0232-organization-structure ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0233-conference-organizer-class-time'
  ) THEN
    RAISE EXCEPTION '0233-conference-organizer-class-time is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0233-conference-organizer-class-time.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0233-conference-organizer-class-time',:'model_sha256',:'schema_sha256');

COMMIT;
