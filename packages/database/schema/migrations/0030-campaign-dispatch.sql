\echo 'Becomuna forward migration 0030-campaign-dispatch'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0029-learner-gradebook-access'
      AND model_sha256='3a60f5e3634bcbaa35d5101200a6f715014f0722025f59100716471932ab67a0'
      AND schema_sha256='ec84f12341284997d7fad3c99090a63236dbc7ffdfc627941ee456471123843f'
  ) THEN
    RAISE EXCEPTION '0030-campaign-dispatch requires the frozen 0029-learner-gradebook-access ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0030-campaign-dispatch'
  ) THEN
    RAISE EXCEPTION '0030-campaign-dispatch is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0030-campaign-dispatch.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0030-campaign-dispatch',:'model_sha256',:'schema_sha256');

COMMIT;
