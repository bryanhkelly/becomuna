\echo 'Becomuna forward migration 0147-launch-studio-conversations'
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.becomuna_migration_history
    WHERE version='0146-account-self-service'
      AND model_sha256='41f8a88900561b38bc06db92c031d2e98572bfe074fea4fb7f9d6593f0c14519'
      AND schema_sha256='f80996726655b49f64b737b03b1d750bea1a32c1f77f77ad60bc3defc10c86a3'
  ) THEN
    RAISE EXCEPTION '0147-launch-studio-conversations requires the 0146-account-self-service ledger row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.becomuna_migration_history WHERE version='0147-launch-studio-conversations'
  ) THEN
    RAISE EXCEPTION '0147-launch-studio-conversations is already recorded; refusing to execute it again';
  END IF;
END
$$;

\ir ../forward/0147-launch-studio-conversations.sql

INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)
VALUES ('0147-launch-studio-conversations',:'model_sha256',:'schema_sha256');

COMMIT;
