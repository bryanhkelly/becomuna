\echo 'Becomuna forward migration 0164-organization-event-video'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0163-website-renderer-1-17'
      AND model_sha256='d27db3a2ae01be941ef94d558059febaf68902ad6006d4450856c3f1a0e99de9'
      AND schema_sha256='d591a4a600b6d7414f905f00145b64f1e0fd33528592df3e9e9ab6b388b7240a'
  ) THEN
    RAISE EXCEPTION '0164-organization-event-video requires the 0163-website-renderer-1-17 ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0164-organization-event-video'
  ) THEN
    RAISE EXCEPTION '0164-organization-event-video is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0164-organization-event-video.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0164-organization-event-video',:'model_sha256',:'schema_sha256');

COMMIT;
