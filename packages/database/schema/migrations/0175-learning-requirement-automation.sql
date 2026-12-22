\echo 'Becomuna forward migration 0175-learning-requirement-automation'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0174-native-meeting-recording'
      AND model_sha256='8fa80a3124e9a59c25c6e365d577976e439e149ba8ca587c4874d5e00f124f4b'
      AND schema_sha256='6b41f2a4a0aa18c616121cad4baf211de061df214c02a14b2aca3b2d1ad1587c'
  ) THEN
    RAISE EXCEPTION '0175-learning-requirement-automation requires the 0174-native-meeting-recording ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0175-learning-requirement-automation'
  ) THEN
    RAISE EXCEPTION '0175-learning-requirement-automation is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0175-learning-requirement-automation.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0175-learning-requirement-automation',:'model_sha256',:'schema_sha256');

COMMIT;
