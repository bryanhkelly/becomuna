\echo 'Becomuna forward migration 0320-guest-invitations-on-my-calendar'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0319-video-for-everyone'
      AND model_sha256='1b2c5aa1632488c3d996faccdd06bb93b2157c79c2fd7d3bdb2dad5bb6640617'
      AND schema_sha256='2817a5331c33a321a74e229a65b0aa5522dc09e751f8c2abf4dfe052505171f5'
  ) THEN
    RAISE EXCEPTION '0320-guest-invitations-on-my-calendar requires the 0319-video-for-everyone ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0320-guest-invitations-on-my-calendar'
  ) THEN
    RAISE EXCEPTION '0320-guest-invitations-on-my-calendar is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0320-guest-invitations-on-my-calendar.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0320-guest-invitations-on-my-calendar',:'model_sha256',:'schema_sha256');

COMMIT;
