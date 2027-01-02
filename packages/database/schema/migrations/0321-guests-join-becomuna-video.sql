\echo 'Becomuna forward migration 0321-guests-join-becomuna-video'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0320-guest-invitations-on-my-calendar'
      AND model_sha256='1b2c5aa1632488c3d996faccdd06bb93b2157c79c2fd7d3bdb2dad5bb6640617'
      AND schema_sha256='b40d7d2675db8f3cc6867b15c62a69b920dbc684182eb29d8a095c8dca9b79b3'
  ) THEN
    RAISE EXCEPTION '0321-guests-join-becomuna-video requires the 0320-guest-invitations-on-my-calendar ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0321-guests-join-becomuna-video'
  ) THEN
    RAISE EXCEPTION '0321-guests-join-becomuna-video is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0321-guests-join-becomuna-video.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0321-guests-join-becomuna-video',:'model_sha256',:'schema_sha256');

COMMIT;
