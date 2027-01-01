\echo 'Becomuna forward migration 0318-platform-video'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0317-ask'
      AND model_sha256='1b2c5aa1632488c3d996faccdd06bb93b2157c79c2fd7d3bdb2dad5bb6640617'
      AND schema_sha256='c8ed345d5b93955f77fe3ba0f0e989efa70d300c9550bcb4e2e3d0f7279caf70'
  ) THEN
    RAISE EXCEPTION '0318-platform-video requires the 0317-ask ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0318-platform-video'
  ) THEN
    RAISE EXCEPTION '0318-platform-video is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0318-platform-video.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0318-platform-video',:'model_sha256',:'schema_sha256');

COMMIT;
