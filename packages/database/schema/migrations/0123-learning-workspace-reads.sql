\echo 'Becomuna forward migration 0123-learning-workspace-reads'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0122-notification-channel-policy'
      AND model_sha256='b4dc99cb2a4d0f6bfae73505c2897c2dbe95a48940c4ae79a94c84b68e3cbd5c'
      AND schema_sha256='113fc5948ed54cf9fe6eeb0220ec30e6070b7ad81992cbdbfe034c035beb1518'
  ) THEN
    RAISE EXCEPTION '0123-learning-workspace-reads requires the 0122-notification-channel-policy ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0123-learning-workspace-reads'
  ) THEN
    RAISE EXCEPTION '0123-learning-workspace-reads is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0123-learning-workspace-reads.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0123-learning-workspace-reads',:'model_sha256',:'schema_sha256');

COMMIT;