\echo 'Becomuna forward migration 0301-classroom-connect-rooms'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0300-registration-deadlines'
      AND model_sha256='dcc7f24f8fc172f50fcfac20bd50f6fe863f46319b7d067514ba3db627cf11e7'
      AND schema_sha256='b3134f75bf437d506ecd162681bdd1ab29ddccfd19db9745c6fb6822f41747d0'
  ) THEN
    RAISE EXCEPTION '0301-classroom-connect-rooms requires the 0300-registration-deadlines ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0301-classroom-connect-rooms'
  ) THEN
    RAISE EXCEPTION '0301-classroom-connect-rooms is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0301-classroom-connect-rooms.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0301-classroom-connect-rooms',:'model_sha256',:'schema_sha256');

COMMIT;
