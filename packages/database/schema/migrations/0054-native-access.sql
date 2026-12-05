\echo 'Becomuna forward migration 0054-native-access'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0053-reporting-runtime'
      AND model_sha256='257adc6f9a4734fb71d72bad03b3a60578a3bf326a102f84eac7b57269ee63af'
      AND schema_sha256='784ca64963d2c91ca903efda439452469af1981ff59777a55257365fc940dbbc'
  ) THEN
    RAISE EXCEPTION '0054-native-access requires the frozen 0053-reporting-runtime ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0054-native-access'
  ) THEN
    RAISE EXCEPTION '0054-native-access is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0054-native-access.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0054-native-access',:'model_sha256',:'schema_sha256');

COMMIT;
