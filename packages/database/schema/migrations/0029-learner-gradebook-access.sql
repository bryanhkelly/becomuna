\echo 'Becomuna forward migration 0029-learner-gradebook-access'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0028-campaign-message-versions'
      AND model_sha256='3a60f5e3634bcbaa35d5101200a6f715014f0722025f59100716471932ab67a0'
      AND schema_sha256='e07db112d65e937e47c1552d774dcd1116287c20e8f9fac1a72015e797844466'
  ) THEN
    RAISE EXCEPTION '0029-learner-gradebook-access requires the frozen 0028-campaign-message-versions ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0029-learner-gradebook-access'
  ) THEN
    RAISE EXCEPTION '0029-learner-gradebook-access is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0029-learner-gradebook-access.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0029-learner-gradebook-access',:'model_sha256',:'schema_sha256');

COMMIT;
