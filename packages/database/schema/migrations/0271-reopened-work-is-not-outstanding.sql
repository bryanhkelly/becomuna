\echo 'Becomuna forward migration 0271-reopened-work-is-not-outstanding'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0270-online-join-and-learner-record-sharing'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='54c13e1bc8e185e07b0dd121613a7aa57a66ce15b467b1ade340dcc6c380937b'
  ) THEN
    RAISE EXCEPTION '0271-reopened-work-is-not-outstanding requires the 0270-online-join-and-learner-record-sharing ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0271-reopened-work-is-not-outstanding'
  ) THEN
    RAISE EXCEPTION '0271-reopened-work-is-not-outstanding is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0271-reopened-work-is-not-outstanding.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0271-reopened-work-is-not-outstanding',:'model_sha256',:'schema_sha256');

COMMIT;
