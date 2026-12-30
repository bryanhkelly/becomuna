\echo 'Becomuna forward migration 0270-online-join-and-learner-record-sharing'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0269-record-search'
      AND model_sha256='cd2bb8c2b65f4805a62de1384f2c8615465188aea55b5e991e61a98fc2ca5e6f'
      AND schema_sha256='2c67cb912b8c55dcf998437ef7e9d08454303bcf90d3d38e4d9387377b1520a4'
  ) THEN
    RAISE EXCEPTION '0270-online-join-and-learner-record-sharing requires the 0269-record-search ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0270-online-join-and-learner-record-sharing'
  ) THEN
    RAISE EXCEPTION '0270-online-join-and-learner-record-sharing is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0270-online-join-and-learner-record-sharing.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0270-online-join-and-learner-record-sharing',:'model_sha256',:'schema_sha256');

COMMIT;
