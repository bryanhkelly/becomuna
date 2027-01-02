\echo 'Becomuna forward migration 0322-class-tools-in-the-meeting'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0321-guests-join-becomuna-video'
      AND model_sha256='1b2c5aa1632488c3d996faccdd06bb93b2157c79c2fd7d3bdb2dad5bb6640617'
      AND schema_sha256='0776235e370355b81be0cc974d5b6390fb8e4c2d4f573d576b7af87dbd3f2e19'
  ) THEN
    RAISE EXCEPTION '0322-class-tools-in-the-meeting requires the 0321-guests-join-becomuna-video ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0322-class-tools-in-the-meeting'
  ) THEN
    RAISE EXCEPTION '0322-class-tools-in-the-meeting is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0322-class-tools-in-the-meeting.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0322-class-tools-in-the-meeting',:'model_sha256',:'schema_sha256');

COMMIT;
