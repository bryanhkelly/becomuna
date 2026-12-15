\echo 'Becomuna forward migration 0092-instruction-supervision-block-roster'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0091-native-email-challenge'
      AND model_sha256='864e778d1e69ce3684a64f2ab884ad2e004c7b2f8bfeb014f6988a27de0b476d'
      AND schema_sha256='db8ecd56db449f2fcb02e94afc416517e14c0afae3c1f875124868938217be36'
  ) THEN
    RAISE EXCEPTION '0092-instruction-supervision-block-roster requires the frozen 0091-native-email-challenge ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0092-instruction-supervision-block-roster'
  ) THEN
    RAISE EXCEPTION '0092-instruction-supervision-block-roster is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0092-instruction-supervision-block-roster.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0092-instruction-supervision-block-roster',:'model_sha256',:'schema_sha256');

COMMIT;