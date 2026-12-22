\echo 'Becomuna forward migration 0174-native-meeting-recording'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0173-learner-journey-notifications'
      AND model_sha256='ac1827284e5b7d6874c2ddb949e892bccdc74330df508a11e5e55c943a3b30b4'
      AND schema_sha256='a009a158b3fa42595777a49a91a00c7c645db85e4088cbb0211a2844d264e9d2'
  ) THEN
    RAISE EXCEPTION '0174-native-meeting-recording requires the 0173-learner-journey-notifications ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0174-native-meeting-recording'
  ) THEN
    RAISE EXCEPTION '0174-native-meeting-recording is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0174-native-meeting-recording.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0174-native-meeting-recording',:'model_sha256',:'schema_sha256');

COMMIT;
