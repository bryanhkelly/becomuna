\echo 'Becomuna forward migration 0323-website-program-listing'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0322-class-tools-in-the-meeting'
      AND model_sha256='1b2c5aa1632488c3d996faccdd06bb93b2157c79c2fd7d3bdb2dad5bb6640617'
      AND schema_sha256='4adc3953e801b08272268470f907acd3c26037b6b15078a8de728b0b4b77429c'
  ) THEN
    RAISE EXCEPTION '0323-website-program-listing requires the 0322-class-tools-in-the-meeting ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0323-website-program-listing'
  ) THEN
    RAISE EXCEPTION '0323-website-program-listing is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0323-website-program-listing.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0323-website-program-listing',:'model_sha256',:'schema_sha256');

COMMIT;
